import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import { EmailOtpVerifier } from './EmailOtpVerifier';
import { api, ApiClientError } from '@/lib/api/client';

describe('EmailOtpVerifier (apps/web/components/auth/EmailOtpVerifier)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('validates email before sending OTP and normalizes email (trim + lowercase)', async () => {
    const sendSpy = vi.spyOn(api, 'sendRegistrationOtp').mockResolvedValueOnce({
      challengeId: 'chal-1',
      email: 'buyer@craftsure.ai',
      maskedEmail: 'b***r@craftsure.ai',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });

    const { rerender } = render(
      <EmailOtpVerifier email="invalid-email" onVerified={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /send otp/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email address/i);
    expect(sendSpy).not.toHaveBeenCalled();

    rerender(<EmailOtpVerifier email="  Buyer@CraftSure.AI  " onVerified={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send otp/i }));
    });

    expect(sendSpy).toHaveBeenCalledWith({ email: 'buyer@craftsure.ai' });
    expect(screen.getByText('b***r@craftsure.ai')).toBeInTheDocument();
  });

  it('handles 60s resend cooldown, wrong/expired OTP errors, 503 unavailability, and successful verification', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T10:00:00.000Z'));

    vi.spyOn(api, 'sendRegistrationOtp')
      .mockRejectedValueOnce(
        new ApiClientError(503, 'Service down', 'EMAIL_PROVIDER_NOT_CONFIGURED'),
      )
      .mockResolvedValueOnce({
        challengeId: 'chal-2',
        email: 'buyer@craftsure.ai',
        maskedEmail: 'b***r@craftsure.ai',
        expiresAt: '2026-12-10T10:02:00.000Z',
      });

    const onVerified = vi.fn();
    render(<EmailOtpVerifier email="buyer@craftsure.ai" onVerified={onVerified} />);

    // 503 failure
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send otp/i }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /email verification service is currently unavailable/i,
    );

    // Successful send
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send otp/i }));
    });
    expect(screen.getByRole('button', { name: /resend otp in 60s/i })).toBeDisabled();

    // Wrong OTP
    vi.spyOn(api, 'verifyRegistrationOtp').mockRejectedValueOnce(
      new ApiClientError(400, 'Invalid or expired verification code.', 'OTP_INVALID'),
    );
    fireEvent.change(screen.getByLabelText(/6-digit verification code/i), {
      target: { value: '000000' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /verify code/i }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid or expired verification code/i);

    // Valid OTP
    vi.spyOn(api, 'verifyRegistrationOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: 'chal-2',
      email: 'buyer@craftsure.ai',
      registrationToken: 'reg-tok-2',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });
    fireEvent.change(screen.getByLabelText(/6-digit verification code/i), {
      target: { value: '123456' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /verify code/i }));
    });

    expect(screen.getByRole('status')).toHaveTextContent(/email verified \(buyer@craftsure\.ai\)/i);
    expect(onVerified).toHaveBeenCalledWith({
      challengeId: 'chal-2',
      email: 'buyer@craftsure.ai',
      registrationToken: 'reg-tok-2',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });
  });

  it('resets verified state when email prop changes', async () => {
    vi.spyOn(api, 'sendRegistrationOtp').mockResolvedValueOnce({
      challengeId: 'chal-3',
      email: 'first@craftsure.ai',
      maskedEmail: 'f***t@craftsure.ai',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
    vi.spyOn(api, 'verifyRegistrationOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: 'chal-3',
      email: 'first@craftsure.ai',
      registrationToken: 'reg-tok-3',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });

    const { rerender } = render(
      <EmailOtpVerifier email="first@craftsure.ai" onVerified={vi.fn()} />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send otp/i }));
    });
    fireEvent.change(await screen.findByLabelText(/6-digit verification code/i), {
      target: { value: '654321' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /verify code/i }));
    });
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<EmailOtpVerifier email="second@craftsure.ai" onVerified={vi.fn()} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send otp/i })).toBeInTheDocument();
  });
});
