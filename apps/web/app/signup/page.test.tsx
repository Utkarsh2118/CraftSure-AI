import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { User, Session } from '@supabase/supabase-js';
import SignUpPage from './page';
import * as supabaseClientModule from '@/lib/supabase/client';
import { api } from '@/lib/api/client';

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

// Mock Header to isolate signup form testing
vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('SignUpPage Component (apps/web/app/signup/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
  });

  it('renders signup form and ensures NO misleading role-selection toggle exists', () => {
    render(<SignUpPage />);

    expect(screen.getByRole('heading', { name: /create your account/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create account/i })).toBeInTheDocument();

    // Critical security check: role selector toggle must NOT exist
    expect(screen.queryByText(/i want to join as/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /artisan \/ maker/i })).not.toBeInTheDocument();
  });

  it('validates required full name before calling signup helper', async () => {
    const user = userEvent.setup();
    const signUpSpy = vi.spyOn(supabaseClientModule, 'signUpWithPassword');

    render(<SignUpPage />);

    const emailInput = screen.getByLabelText(/email address/i);
    const passInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const submitBtn = screen.getByRole('button', { name: /create account/i });

    await user.type(emailInput, 'test@example.com');
    await user.type(passInput, 'StrongPassword123!');
    await user.type(confirmInput, 'StrongPassword123!');
    await user.click(submitBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter your full name.');
    expect(signUpSpy).not.toHaveBeenCalled();
  });

  it('validates invalid email format before calling signup helper', async () => {
    const user = userEvent.setup();
    const signUpSpy = vi.spyOn(supabaseClientModule, 'signUpWithPassword');

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Priya Sharma');
    await user.type(screen.getByLabelText(/email address/i), 'invalid-email');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter a valid email address.');
    expect(signUpSpy).not.toHaveBeenCalled();
  });

  it('validates weak password (< 8 characters) before calling signup helper', async () => {
    const user = userEvent.setup();
    const signUpSpy = vi.spyOn(supabaseClientModule, 'signUpWithPassword');

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Priya Sharma');
    await user.type(screen.getByLabelText(/email address/i), 'priya@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'short');
    await user.type(screen.getByLabelText(/confirm password/i), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Password must be at least 8 characters long.');
    expect(signUpSpy).not.toHaveBeenCalled();
  });

  it('validates password confirmation match before calling signup helper', async () => {
    const user = userEvent.setup();
    const signUpSpy = vi.spyOn(supabaseClientModule, 'signUpWithPassword');

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Priya Sharma');
    await user.type(screen.getByLabelText(/email address/i), 'priya@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'DifferentPassword456!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
    expect(signUpSpy).not.toHaveBeenCalled();
  });

  it('handles duplicate email error from backend/Supabase', async () => {
    const user = userEvent.setup();
    vi.spyOn(supabaseClientModule, 'signUpWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: new Error('User already registered'),
    });

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Existing User');
    await user.type(screen.getByLabelText(/email address/i), 'existing@craftsure.ai');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email address already exists. Please sign in instead.',
    );
  });

  it('handles network failure gracefully without leaking internal details', async () => {
    const user = userEvent.setup();
    vi.spyOn(supabaseClientModule, 'signUpWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: new Error('Failed to fetch from authentication endpoint'),
    });

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Network User');
    await user.type(screen.getByLabelText(/email address/i), 'network@craftsure.ai');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Network error. Please check your internet connection and try again.',
    );
  });

  it('handles signup with email confirmation (session: null) showing clear verification UI without claiming user is logged in', async () => {
    const user = userEvent.setup();
    vi.spyOn(supabaseClientModule, 'signUpWithPassword').mockResolvedValue({
      data: {
        user: { id: 'usr-new-pending', email: 'pending@craftsure.ai' } as unknown as User,
        session: null, // EMAIL CONFIRMATION REQUIRED
      },
      error: null,
    });

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'New Patron');
    await user.type(screen.getByLabelText(/email address/i), 'pending@craftsure.ai');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    // Must show email confirmation screen
    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
    expect(screen.getByText('pending@craftsure.ai')).toBeInTheDocument();
    expect(screen.getByText(/verification required/i)).toBeInTheDocument();

    // Must explicitly state user is NOT logged in yet
    expect(screen.getByText(/you are not signed in yet/i)).toBeInTheDocument();

    // Must provide path to sign in once confirmed
    const signInBtn = screen.getByRole('link', { name: /go to sign in/i });
    expect(signInBtn).toBeInTheDocument();
    expect(signInBtn).toHaveAttribute('href', '/auth/sign-in');

    // Must NOT have navigated away
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('handles successful signup with immediate session and redirects to returnUrl', async () => {
    const user = userEvent.setup();
    vi.spyOn(supabaseClientModule, 'signUpWithPassword').mockResolvedValue({
      data: {
        user: { id: 'usr-new-active', email: 'active@craftsure.ai' } as unknown as User,
        session: { access_token: 'valid-jwt', user: { id: 'usr-new-active' } } as unknown as Session,
      },
      error: null,
    });
    vi.spyOn(api, 'getCurrentUser').mockResolvedValue({
      id: 'usr-new-active',
      email: 'active@craftsure.ai',
      role: 'buyer',
      displayName: 'Active Patron',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(null);

    render(<SignUpPage />);

    await user.type(screen.getByLabelText(/full name/i), 'Active Patron');
    await user.type(screen.getByLabelText(/email address/i), 'active@craftsure.ai');
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPassword123!');
    await user.type(screen.getByLabelText(/confirm password/i), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/catalogue');
    });
  });
});
