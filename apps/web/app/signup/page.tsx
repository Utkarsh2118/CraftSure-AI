'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  Sparkles,
  User,
  AlertCircle,
  Loader2,
  MailCheck,
} from 'lucide-react';

import { Header } from '@/components/layout/Header/Header';
import { GoogleButton } from '@/components/auth/GoogleButton';
import {
  EmailOtpVerifier,
  type RegistrationEmailVerifiedResult,
} from '@/components/auth/EmailOtpVerifier';
import { api, ApiClientError } from '@/lib/api/client';
import { signInWithPassword } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { resolvePostAuthRoute } from '@/lib/auth/routing';
import styles from './page.module.css';

function mapSignupError(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'EMAIL_PROVIDER_NOT_CONFIGURED' || err.status === 503) {
      return 'Email verification service is currently unavailable. Please try again later.';
    }
    if (err.code === 'EMAIL_ALREADY_IN_USE') {
      return 'An account with this email address already exists. Please sign in instead.';
    }
    return err.message;
  }
  const error = err instanceof Error ? err : new Error(String(err));
  const msg = error.message.toLowerCase();
  if (
    msg.includes('user already registered') ||
    msg.includes('already registered') ||
    msg.includes('already exists') ||
    msg.includes('email already in use')
  ) {
    return 'An account with this email address already exists. Please sign in instead.';
  }
  if (
    msg.includes('password') &&
    (msg.includes('weak') || msg.includes('least') || msg.includes('short'))
  ) {
    return 'Password is too weak. Please choose a password with at least 8 characters.';
  }
  if (
    msg.includes('valid email') ||
    msg.includes('invalid email') ||
    msg.includes('email format') ||
    msg.includes('unable to validate email')
  ) {
    return 'Please enter a valid email address.';
  }
  if (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('abort') ||
    msg.includes('timeout') ||
    msg.includes('offline')
  ) {
    return 'Network error. Please check your internet connection and try again.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Too many requests. Please wait a moment and try again.';
  }
  if (
    msg.includes('database') ||
    msg.includes('postgres') ||
    msg.includes('internal') ||
    msg.includes('syntax')
  ) {
    return 'Unable to complete registration. Please try again later.';
  }
  return error.message || 'Unable to create your account. Please verify your details and try again.';
}

function SignUpContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawReturnUrl = searchParams.get('returnUrl');
  const { syncSessionProfile } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [verifiedOtp, setVerifiedOtp] = useState<
    (RegistrationEmailVerifiedResult & { readonly verifiedEmail: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter your full name.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!password || password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please ensure both passwords match.');
      return;
    }

    if (!verifiedOtp || verifiedOtp.verifiedEmail !== cleanEmail) {
      setError('Please verify your email address with an OTP before creating your account.');
      return;
    }

    const expiresAtMs = Date.parse(verifiedOtp.expiresAt);
    if (Number.isNaN(expiresAtMs) || Date.now() >= expiresAtMs) {
      setVerifiedOtp(null);
      setError('Your email verification has expired. Please request and verify a new OTP.');
      return;
    }

    setIsSubmitting(true);

    try {
      await api.completeBuyerRegistration({
        challengeId: verifiedOtp.challengeId,
        registrationToken: verifiedOtp.registrationToken,
        email: cleanEmail,
        password,
        displayName: cleanName,
      });

      const { data, error: signInError } = await signInWithPassword(cleanEmail, password);

      if (signInError) {
        setIsSubmitting(false);
        if (signInError.message.toLowerCase().includes('email not confirmed')) {
          setVerificationEmail(cleanEmail);
          return;
        }
        setError('Account created, but automatic sign-in failed. Please sign in to continue.');
        return;
      }

      if (!data.session?.access_token) {
        setIsSubmitting(false);
        setVerificationEmail(cleanEmail);
        return;
      }

      const synced = await syncSessionProfile(data.session.access_token);
      if (!synced) {
        setIsSubmitting(false);
        setError('Account created, but we could not verify your profile with the server. Please sign in to continue.');
        return;
      }

      const targetRoute = resolvePostAuthRoute({
        role: synced.profile.role,
        artisanStatus: synced.artisanProfile?.approvalStatus ?? null,
        returnUrl: rawReturnUrl,
      });

      router.push(targetRoute);
    } catch (err) {
      setIsSubmitting(false);
      if (err instanceof ApiClientError && err.code === 'OTP_TOKEN_INVALID') {
        setVerifiedOtp(null);
      }
      setError(mapSignupError(err));
    }
  };

  return (
    <div className={styles.signInCard}>
      {/* LEFT BRAND PANEL */}
      <section className={styles.brandPanel}>
        <div className={styles.brandContent}>
          <div className={styles.brandBadge}>
            <Sparkles size={15} />
            <span>CRAFTED WITH HERITAGE</span>
          </div>

          <h1 className={styles.brandTitle}>
            Join the movement
            <br />
            preserving <span>heritage.</span>
          </h1>

          <p className={styles.brandDescription}>
            Discover authentic Indian handicrafts, connect directly
            with skilled artisans, and champion the beauty of
            centuries-old handmade traditions.
          </p>

          <div className={styles.brandDivider} />

          <div className={styles.brandFeatures}>
            <div className={styles.brandFeature}>
              <div className={styles.featureIcon}>
                <ShieldCheck size={19} />
              </div>

              <div>
                <h3>Authentic GI-Tagged Crafts</h3>
                <p>Every craft is verified for genuine regional provenance.</p>
              </div>
            </div>

            <div className={styles.brandFeature}>
              <div className={styles.featureIcon}>
                <UserCheckIcon size={19} />
              </div>

              <div>
                <h3>Direct Artisan Empowerment</h3>
                <p>Supporting traditional craft clusters and master makers.</p>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.brandFooter}>
          <span>CRAFTSURE AI</span>
          <span>India&apos;s heritage, reimagined.</span>
        </div>
      </section>

      {/* RIGHT FORM PANEL */}
      <section className={styles.formPanel}>
        {verificationEmail ? (
          /* EMAIL VERIFICATION REQUIRED STATE */
          <div className={styles.successBox}>
            <div className={styles.successIcon}>
              <MailCheck size={36} />
            </div>

            <span className={styles.formEyebrow}>
              VERIFY YOUR EMAIL
            </span>

            <h2 className={styles.formTitle}>
              Check your inbox
            </h2>

            <p className={styles.successText}>
              We have sent a verification link to:
            </p>

            <div className={styles.userInfo}>
              <span className={styles.userEmail}>{verificationEmail}</span>
              <span className={styles.roleBadge}>Verification Required</span>
            </div>

            <div className={styles.rbacNotice}>
              <ShieldCheck size={19} />
              <p>
                Please check your email and follow the confirmation link to activate your CraftSure AI account.
                You are not signed in yet. Once confirmed, you can sign in to access your account.
              </p>
            </div>

            <div className={styles.successActions}>
              <Link href="/auth/sign-in" className={styles.submitBtn}>
                <span>Go to Sign In</span>
                <ArrowRight size={18} />
              </Link>
            </div>
          </div>
        ) : (
          /* SIGNUP FORM */
          <>
            <div className={styles.formHeader}>
              <span className={styles.formEyebrow}>
                JOIN CRAFTSURE AI
              </span>

              <h2 className={styles.formTitle}>
                Create your account
              </h2>

              <p className={styles.formSubtitle}>
                Sign up to explore authentic crafts and connect with creators.
              </p>
            </div>

            {error && (
              <div className={styles.errorMessage} role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}

            <GoogleButton
              label="Sign up with Google"
              returnUrl={rawReturnUrl ?? undefined}
              onError={(err) => setError(err)}
            />

            <div className={styles.divider}>
              <span>or sign up with email</span>
            </div>

            <form onSubmit={handleSubmit} className={styles.form} noValidate>
              {/* FULL NAME */}
              <div className={styles.fieldGroup}>
                <label htmlFor="name" className={styles.label}>
                  Full name
                </label>

                <div className={styles.inputWrapper}>
                  <User size={18} className={styles.inputIcon} />

                  <input
                    id="name"
                    type="text"
                    required
                    autoComplete="name"
                    disabled={isSubmitting}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className={styles.input}
                  />
                </div>
              </div>

              {/* EMAIL */}
              <div className={styles.fieldGroup}>
                <label htmlFor="email" className={styles.label}>
                  Email address
                </label>

                <div className={styles.inputWrapper}>
                  <Mail size={18} className={styles.inputIcon} />

                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    disabled={isSubmitting}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (verifiedOtp) {
                        setVerifiedOtp(null);
                      }
                      setError(null);
                    }}
                    placeholder="name@example.com"
                    className={styles.input}
                  />
                </div>
              </div>

              {/* PASSWORD */}
              <div className={styles.fieldGroup}>
                <label htmlFor="password" className={styles.label}>
                  Password
                </label>

                <div className={styles.inputWrapper}>
                  <LockKeyhole size={18} className={styles.inputIcon} />

                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a password (min. 8 characters)"
                    className={styles.input}
                  />

                  <button
                    type="button"
                    className={styles.passwordToggle}
                    onClick={() => setShowPassword(!showPassword)}
                    disabled={isSubmitting}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* CONFIRM PASSWORD */}
              <div className={styles.fieldGroup}>
                <label htmlFor="confirmPassword" className={styles.label}>
                  Confirm password
                </label>

                <div className={styles.inputWrapper}>
                  <LockKeyhole size={18} className={styles.inputIcon} />

                  <input
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm your password"
                    className={styles.input}
                  />

                  <button
                    type="button"
                    className={styles.passwordToggle}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    disabled={isSubmitting}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* EMAIL OTP VERIFICATION */}
              <div className={styles.fieldGroup}>
                <EmailOtpVerifier
                  email={email}
                  disabled={isSubmitting}
                  onVerified={(result) => {
                    setError(null);
                    setVerifiedOtp({
                      ...result,
                      verifiedEmail: email.trim().toLowerCase(),
                    });
                  }}
                  onReset={() => setVerifiedOtp(null)}
                />
              </div>

              {/* SUBMIT BUTTON */}
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={18} className={styles.spinnerIcon} />
                    <span>Creating account...</span>
                  </>
                ) : (
                  <>
                    <span>Create account</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>

              <div className={styles.secureNote}>
                <ShieldCheck size={16} />
                <span>
                  Your account and personal data are strictly protected.
                </span>
              </div>
            </form>

            <div className={styles.bottomText}>
              Already have an account?{' '}
              <Link href="/auth/sign-in" className={styles.signupLink}>
                Sign in
              </Link>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// UserCheck icon helper to maintain existing heritage panel styling
function UserCheckIcon({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <polyline points="16 11 18 13 22 9" />
    </svg>
  );
}

export default function SignUpPage() {
  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className={styles.pageContainer}>
          <Suspense fallback={<div className={styles.signInCard} />}>
            <SignUpContent />
          </Suspense>
          <p className={styles.copyright}>
            © 2026 CraftSure AI. Celebrating India&apos;s craftsmanship.
          </p>
        </div>
      </main>
    </>
  );
}