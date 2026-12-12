import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { User, Session } from '@supabase/supabase-js';
import SignUpPage from './page';
import * as supabaseClientModule from '@/lib/supabase/client';
import { api, ApiClientError } from '@/lib/api/client';

const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => ({
    get: (key: string) => (key === 'returnUrl' ? '/catalogue' : null),
  }),
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

async function fillAndVerifyEmail(
  user: ReturnType<typeof userEvent.setup>,
  email = 'active@craftsure.ai',
) {
  const futureExpires = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const tokenExpires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const normalizedEmail = email.trim().toLowerCase();

  const sendOtpSpy = vi.spyOn(api, 'sendRegistrationOtp').mockResolvedValueOnce({
    challengeId: '00000000-0000-4000-8000-000000000011',
    email: normalizedEmail,
    maskedEmail: `${normalizedEmail[0]}***@craftsure.ai`,
    expiresAt: futureExpires,
  });
  const verifyOtpSpy = vi.spyOn(api, 'verifyRegistrationOtp').mockResolvedValueOnce({
    verified: true,
    challengeId: '00000000-0000-4000-8000-000000000011',
    email: normalizedEmail,
    registrationToken: 'reg-tok-secret-1',
    expiresAt: tokenExpires,
  });

  fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Active Patron' } });
  fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: 'StrongPassword123!' },
  });
  fireEvent.change(screen.getByLabelText(/confirm password/i), {
    target: { value: 'StrongPassword123!' },
  });
  await user.click(screen.getByRole('button', { name: /send otp/i }));

  const otpInput = await screen.findByLabelText(/6-digit verification code/i);
  fireEvent.change(otpInput, { target: { value: '123456' } });
  await user.click(screen.getByRole('button', { name: /verify code/i }));

  await screen.findByText(new RegExp(`email verified \\(${normalizedEmail}\\)`, 'i'));
  return { sendOtpSpy, verifyOtpSpy };
}

describe('SignUpPage with Buyer Email OTP (apps/web/app/signup/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders signup form with email OTP verifier and NO role-selection toggle', () => {
    render(<SignUpPage />);

    expect(screen.getByRole('heading', { name: /create your account/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send otp/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create account/i })).toBeInTheDocument();

    expect(screen.queryByText(/i want to join as/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /artisan \/ maker/i })).not.toBeInTheDocument();
  });

  it('validates name, email, weak password, and password mismatch before completing registration', async () => {
    const user = userEvent.setup();
    const completeSpy = vi.spyOn(api, 'completeBuyerRegistration');

    render(<SignUpPage />);

    // Missing name
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'test@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPassword123!' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'StrongPassword123!' } });
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter your full name.');

    // Invalid email
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Priya Sharma' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'invalid-email' } });
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter a valid email address.');

    // Weak password
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'priya@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'short' } });
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Password must be at least 8 characters long.',
    );

    // Password mismatch
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPassword123!' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'DifferentPassword456!' } });
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');

    expect(completeSpy).not.toHaveBeenCalled();
  });

  it('blocks registration completion until email address is OTP verified', async () => {
    const user = userEvent.setup();
    const completeSpy = vi.spyOn(api, 'completeBuyerRegistration');

    render(<SignUpPage />);

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Priya Sharma' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'priya@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPassword123!' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'StrongPassword123!' } });
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Please verify your email address with an OTP before creating your account.',
    );
    expect(completeSpy).not.toHaveBeenCalled();
  });

  it('invalidates prior OTP verification if email changes', async () => {
    const user = userEvent.setup();
    const completeSpy = vi.spyOn(api, 'completeBuyerRegistration');

    render(<SignUpPage />);
    await fillAndVerifyEmail(user, 'first@craftsure.ai');

    // Change email -> invalidates verification
    await user.clear(screen.getByLabelText(/email address/i));
    await user.type(screen.getByLabelText(/email address/i), 'changed@craftsure.ai');
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /please verify your email address with an otp/i,
    );
    expect(completeSpy).not.toHaveBeenCalled();
  });

  it('completes OTP-verified registration, signs in, syncs profile, and redirects to returnUrl without calling signUpWithPassword', async () => {
    const user = userEvent.setup();
    const legacySignUpSpy = vi.spyOn(supabaseClientModule, 'signUpWithPassword');

    render(<SignUpPage />);
    const { sendOtpSpy, verifyOtpSpy } = await fillAndVerifyEmail(user);

    const completeSpy = vi.spyOn(api, 'completeBuyerRegistration').mockResolvedValueOnce({
      user: {
        id: 'usr-new-active',
        email: 'active@craftsure.ai',
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        role: 'buyer',
        displayName: 'Active Patron',
        phone: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
      },
    });
    const signInSpy = vi.spyOn(supabaseClientModule, 'signInWithPassword').mockResolvedValueOnce({
      data: {
        user: { id: 'usr-new-active', email: 'active@craftsure.ai' } as unknown as User,
        session: {
          access_token: 'valid-jwt',
          user: { id: 'usr-new-active' },
        } as unknown as Session,
      },
      error: null,
    });
    vi.spyOn(api, 'getCurrentUser').mockResolvedValueOnce({
      id: 'usr-new-active',
      email: 'active@craftsure.ai',
      emailVerified: true,
      emailVerifiedAt: new Date().toISOString(),
      phone: null,
      phoneVerified: false,
      role: 'buyer',
      displayName: 'Active Patron',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValueOnce(null);

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(sendOtpSpy).toHaveBeenCalledWith({
      email: 'active@craftsure.ai',
    });
    expect(verifyOtpSpy).toHaveBeenCalledWith({
      challengeId: '00000000-0000-4000-8000-000000000011',
      otp: '123456',
    });
    expect(completeSpy).toHaveBeenCalledWith({
      challengeId: '00000000-0000-4000-8000-000000000011',
      registrationToken: 'reg-tok-secret-1',
      email: 'active@craftsure.ai',
      password: 'StrongPassword123!',
      displayName: 'Active Patron',
    });
    expect(signInSpy).toHaveBeenCalledWith('active@craftsure.ai', 'StrongPassword123!');
    expect(legacySignUpSpy).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/catalogue');
    });
  });

  it('prevents duplicate completeBuyerRegistration submissions while in-flight', async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillAndVerifyEmail(user);

    let resolveComplete!: (val: {
      user: {
        id: string;
        email: string;
        emailVerified: boolean;
        emailVerifiedAt: string;
        role: 'buyer';
        displayName: string;
        phone: string | null;
        phoneVerified: boolean;
        phoneVerifiedAt: string | null;
      };
    }) => void;

    const completeSpy = vi.spyOn(api, 'completeBuyerRegistration').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveComplete = resolve;
        }),
    );
    vi.spyOn(supabaseClientModule, 'signInWithPassword').mockResolvedValueOnce({
      data: { user: null, session: null },
      error: null,
    });

    const submitBtn = screen.getByRole('button', { name: /create account/i });
    await user.click(submitBtn);
    await user.click(submitBtn);
    expect(completeSpy).toHaveBeenCalledTimes(1);

    resolveComplete({
      user: {
        id: 'usr-1',
        email: 'active@craftsure.ai',
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        role: 'buyer',
        displayName: 'Active Patron',
        phone: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
      },
    });
    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
  });

  it('shows email confirmation UI if session is null after registration', async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillAndVerifyEmail(user, 'pending@craftsure.ai');

    vi.spyOn(api, 'completeBuyerRegistration').mockResolvedValueOnce({
      user: {
        id: 'usr-pending',
        email: 'pending@craftsure.ai',
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        role: 'buyer',
        displayName: 'Active Patron',
        phone: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
      },
    });
    vi.spyOn(supabaseClientModule, 'signInWithPassword').mockResolvedValueOnce({
      data: { user: null, session: null },
      error: new Error('Email not confirmed'),
    });

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
    expect(screen.getByText('pending@craftsure.ai')).toBeInTheDocument();
    expect(screen.getByText(/you are not signed in yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to sign in/i })).toHaveAttribute(
      'href',
      '/auth/sign-in',
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('surfaces Email 503, duplicate email 409, and invalid registration token errors clearly', async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);

    // 1. Email provider unconfigured on send
    vi.spyOn(api, 'sendRegistrationOtp').mockRejectedValueOnce(
      new ApiClientError(503, 'Email provider unavailable', 'EMAIL_PROVIDER_NOT_CONFIGURED'),
    );
    await user.type(screen.getByLabelText(/full name/i), 'Active Patron');
    await user.type(screen.getByLabelText(/email address/i), 'dup@craftsure.ai');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /send otp/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /email verification service is currently unavailable/i,
    );

    // 2. Verify OTP and test duplicate email & invalid token on completeBuyerRegistration
    vi.spyOn(api, 'sendRegistrationOtp').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000013',
      email: 'dup@craftsure.ai',
      maskedEmail: 'd***p@craftsure.ai',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
    vi.spyOn(api, 'verifyRegistrationOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000013',
      email: 'dup@craftsure.ai',
      registrationToken: 'reg-tok-err',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    await user.click(screen.getByRole('button', { name: /send otp/i }));
    await user.type(await screen.findByLabelText(/6-digit verification code/i), '123456');
    await user.click(screen.getByRole('button', { name: /verify code/i }));
    await screen.findByText(/email verified \(dup@craftsure\.ai\)/i);

    vi.spyOn(api, 'completeBuyerRegistration').mockRejectedValueOnce(
      new ApiClientError(409, 'An account with this email address already exists.', 'EMAIL_ALREADY_IN_USE'),
    );
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /an account with this email address already exists/i,
    );

    vi.spyOn(api, 'completeBuyerRegistration').mockRejectedValueOnce(
      new ApiClientError(
        400,
        'Verification session is invalid, expired, or already used.',
        'OTP_TOKEN_INVALID',
      ),
    );
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /verification session is invalid, expired, or already used/i,
    );
  });
});
