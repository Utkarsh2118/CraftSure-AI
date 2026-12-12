'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { Button, ErrorMessage, Input } from '@/components/ui';
import { api, ApiClientError } from '@/lib/api/client';

const EMAIL_ADDRESS_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const MAX_EMAIL_LENGTH = 254;
const RESEND_COOLDOWN_SECONDS = 60;

export interface RegistrationEmailVerifiedResult {
  readonly challengeId: string;
  readonly email: string;
  readonly registrationToken: string;
  readonly expiresAt: string;
}

export interface EmailOtpVerifierProps {
  readonly email: string;
  readonly disabled?: boolean;
  readonly onVerified: (result: RegistrationEmailVerifiedResult) => void;
  readonly onReset?: () => void;
}

export function normalizeEmailInput(rawEmail: string): string | null {
  if (typeof rawEmail !== 'string' || /[\r\n]/.test(rawEmail)) {
    return null;
  }
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > MAX_EMAIL_LENGTH) {
    return null;
  }
  return EMAIL_ADDRESS_REGEX.test(normalized) ? normalized : null;
}

function mapOtpApiError(err: unknown): { message: string; code?: string } {
  if (err instanceof ApiClientError) {
    if (err.code === 'EMAIL_PROVIDER_NOT_CONFIGURED' || err.status === 503) {
      return {
        code: err.code,
        message: 'Email verification service is currently unavailable. Please try again later.',
      };
    }
    return { code: err.code, message: err.message };
  }
  if (err instanceof Error && err.message) {
    return { message: err.message };
  }
  return { message: 'Unable to complete email verification. Please try again.' };
}

function formatRemainingExpiry(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function EmailOtpVerifier(props: EmailOtpVerifierProps) {
  const [otpInput, setOtpInput] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [challengeEmail, setChallengeEmail] = useState<string | null>(null);
  const [maskedEmail, setMaskedEmail] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const normalizedPropEmail = props.email.trim().toLowerCase();

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (!expiresAt || isVerified) {
      return;
    }

    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, isVerified]);

  const isEmailChanged = Boolean(
    (challengeEmail && challengeEmail !== normalizedPropEmail) ||
      (verifiedEmail && verifiedEmail !== normalizedPropEmail),
  );

  const activeChallengeId = isEmailChanged ? null : challengeId;
  const activeMaskedEmail = isEmailChanged ? null : maskedEmail;
  const activeExpiresAt = isEmailChanged ? null : expiresAt;
  const activeIsVerified = isEmailChanged ? false : isVerified;
  const activeVerifiedEmail = isEmailChanged ? null : verifiedEmail;

  const expirySecondsLeft =
    activeExpiresAt && !activeIsVerified
      ? (() => {
          const diffMs = Date.parse(activeExpiresAt) - nowMs;
          return Number.isNaN(diffMs) ? 0 : Math.max(0, Math.ceil(diffMs / 1000));
        })()
      : null;

  const isExpired = expirySecondsLeft !== null && expirySecondsLeft <= 0;

  const handleSendOtp = async () => {
    if (isSending || isVerifying || props.disabled || cooldownSeconds > 0) return;

    setApiError(null);
    const normalizedEmail = normalizeEmailInput(props.email);
    if (!normalizedEmail) {
      setApiError('Please enter a valid email address before requesting a verification code.');
      return;
    }

    setIsSending(true);
    props.onReset?.();

    try {
      const result = await api.sendRegistrationOtp({
        email: normalizedEmail,
      });

      setChallengeId(result.challengeId);
      setChallengeEmail(normalizedEmail);
      setMaskedEmail(result.maskedEmail);
      setExpiresAt(result.expiresAt);
      setNowMs(Date.now());
      setOtpInput('');
      setIsVerified(false);
      setVerifiedEmail(null);
      setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      const mapped = mapOtpApiError(err);
      setApiError(mapped.message);
    } finally {
      setIsSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (
      !activeChallengeId ||
      otpInput.length !== 6 ||
      isExpired ||
      isSending ||
      isVerifying ||
      props.disabled
    ) {
      return;
    }

    setApiError(null);
    setIsVerifying(true);

    try {
      const res = await api.verifyRegistrationOtp({
        challengeId: activeChallengeId,
        otp: otpInput,
      });
      setIsVerified(true);
      setVerifiedEmail(res.email);
      props.onVerified({
        challengeId: res.challengeId,
        email: res.email,
        registrationToken: res.registrationToken,
        expiresAt: res.expiresAt,
      });
    } catch (err) {
      const mapped = mapOtpApiError(err);
      setApiError(mapped.message);
      if (mapped.code === 'OTP_EXPIRED' || mapped.code === 'OTP_MAX_ATTEMPTS') {
        setChallengeId(null);
        setExpiresAt(null);
        setOtpInput('');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void handleSendOtp()}
          isLoading={isSending}
          disabled={props.disabled || isVerifying || cooldownSeconds > 0}
        >
          {cooldownSeconds > 0
            ? `Resend OTP in ${cooldownSeconds}s`
            : activeChallengeId
              ? 'Resend OTP'
              : 'Send OTP'}
        </Button>

        {activeIsVerified && activeVerifiedEmail && (
          <span
            role="status"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              color: '#166534',
              fontSize: '0.875rem',
              fontWeight: 600,
            }}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            Email Verified ({activeVerifiedEmail})
          </span>
        )}
      </div>

      {activeChallengeId && !activeIsVerified && (
        <div
          style={{
            display: 'grid',
            gap: '0.75rem',
            padding: '0.85rem',
            borderRadius: '8px',
            border: '1px solid #d1d5db',
            background: '#f9fafb',
          }}
        >
          <p style={{ margin: 0, fontSize: '0.85rem', color: '#374151' }}>
            <ShieldCheck
              size={15}
              aria-hidden="true"
              style={{ verticalAlign: 'text-bottom', marginRight: '0.35rem' }}
            />
            Enter the 6-digit code sent to <strong>{activeMaskedEmail ?? 'your email'}</strong>.
            {expirySecondsLeft !== null && !isExpired && (
              <> Expires in {formatRemainingExpiry(expirySecondsLeft)}.</>
            )}
          </p>

          {isExpired && (
            <ErrorMessage
              display="inline"
              message="Verification code has expired. Please request a new code."
            />
          )}

          <Input
            id="buyer-otp-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            label="6-Digit Verification Code"
            placeholder="123456"
            value={otpInput}
            onChange={(e) => {
              setApiError(null);
              setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
            }}
            disabled={props.disabled || isVerifying || isExpired}
          />

          <div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleVerifyOtp()}
              isLoading={isVerifying}
              disabled={props.disabled || isSending || isExpired || otpInput.length !== 6}
            >
              Verify Code
            </Button>
          </div>
        </div>
      )}

      {apiError && <ErrorMessage display="block" message={apiError} />}
    </div>
  );
}
