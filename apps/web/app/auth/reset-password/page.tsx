'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldAlert,
} from 'lucide-react';

import { Header } from '@/components/layout/Header/Header';
import { getCurrentUser, updateUserPassword, getSupabaseBrowserClient } from '@/lib/supabase/client';
import styles from './page.module.css';

function ResetPasswordContent() {
  const [hasValidSession, setHasValidSession] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function checkRecoverySession() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (isMounted) setHasValidSession(false);
        return;
      }

      // Check current user
      const user = await getCurrentUser();
      if (user && isMounted) {
        setHasValidSession(true);
        return;
      }

      // Also listen briefly for recovery token processing
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (isMounted) {
          if (event === 'PASSWORD_RECOVERY' || (session && session.user)) {
            setHasValidSession(true);
          } else {
            setHasValidSession(false);
          }
        }
      });

      // Timeout fallback if no recovery session detected within 3.5s
      const timer = setTimeout(() => {
        if (isMounted && hasValidSession === null) {
          setHasValidSession(false);
        }
      }, 3500);

      return () => {
        subscription.unsubscribe();
        clearTimeout(timer);
      };
    }

    void checkRecoverySession();

    return () => {
      isMounted = false;
    };
  }, [hasValidSession]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (password.length < 6) {
      setErrorMessage('New password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please ensure both passwords match.');
      return;
    }

    setIsSubmitting(true);

    try {
      const { error } = await updateUserPassword(password);

      if (error) {
        setIsSubmitting(false);
        setErrorMessage(error.message || 'Failed to update your password. Please try again.');
        return;
      }

      setIsSubmitting(false);
      setIsSuccess(true);
    } catch (err) {
      setIsSubmitting(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'An unexpected error occurred. Please try again.',
      );
    }
  };

  return (
    <div className={styles.card}>
      {/* LEFT BRAND PANEL */}
      <section className={styles.brandPanel}>
        <div className={styles.brandContent}>
          <div className={styles.brandBadge}>
            <Sparkles size={15} />
            <span>ACCOUNT SECURITY</span>
          </div>

          <h1 className={styles.brandTitle}>
            Secure your
            <br />
            <span>account.</span>
          </h1>

          <p className={styles.brandDescription}>
            Choose a strong, unique password to safeguard your artisan orders,
            provenance verifications, and marketplace profile.
          </p>
        </div>

        <div className={styles.brandFooter}>
          <span>CRAFTSURE AI</span>
          <span>Encrypted Credentials</span>
        </div>
      </section>

      {/* RIGHT FORM PANEL */}
      <section className={styles.formPanel}>
        {hasValidSession === null ? (
          <div className={styles.loadingBox}>
            <Loader2 size={32} className={styles.spinnerIcon} />
            <p>Verifying secure recovery session...</p>
          </div>
        ) : !hasValidSession ? (
          <div className={styles.successBox}>
            <div className={styles.errorIcon}>
              <ShieldAlert size={36} />
            </div>

            <span className={styles.formEyebrow}>RECOVERY SESSION EXPIRED</span>
            <h2 className={styles.successTitle}>Invalid recovery link</h2>
            <p className={styles.successDescription}>
              This password recovery link is invalid, expired, or has already been used.
              Please request a new recovery link to continue.
            </p>

            <Link href="/forgot-password" className={styles.submitBtn}>
              <span>Request new recovery link</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        ) : isSuccess ? (
          <div className={styles.successBox}>
            <div className={styles.successIcon}>
              <CheckCircle2 size={36} />
            </div>

            <span className={styles.formEyebrow}>PASSWORD UPDATED</span>
            <h2 className={styles.successTitle}>Your password has been reset!</h2>
            <p className={styles.successDescription}>
              Your account credentials have been successfully updated. You can now sign in
              with your new password.
            </p>

            <Link href="/auth/sign-in" className={styles.submitBtn}>
              <span>Proceed to sign in</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <>
            <div className={styles.formHeader}>
              <span className={styles.formEyebrow}>SET NEW PASSWORD</span>
              <h2 className={styles.formTitle}>Reset your password</h2>
              <p className={styles.formSubtitle}>
                Please enter and confirm your new password below.
              </p>
            </div>

            {errorMessage && (
              <div className={styles.errorMessage} role="alert">
                <AlertCircle size={18} />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className={styles.form} noValidate>
              {/* NEW PASSWORD */}
              <div className={styles.fieldGroup}>
                <label htmlFor="new-password" className={styles.label}>
                  New password
                </label>

                <div className={styles.inputWrapper}>
                  <LockKeyhole size={18} className={styles.inputIcon} />
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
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
                <label htmlFor="confirm-password" className={styles.label}>
                  Confirm new password
                </label>

                <div className={styles.inputWrapper}>
                  <LockKeyhole size={18} className={styles.inputIcon} />
                  <input
                    id="confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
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

              <button
                type="submit"
                disabled={isSubmitting}
                className={styles.submitBtn}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={18} className={styles.spinnerIcon} />
                    <span>Updating password...</span>
                  </>
                ) : (
                  <>
                    <span>Update password</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className={styles.pageContainer}>
          <Suspense fallback={<div className={styles.card} />}>
            <ResetPasswordContent />
          </Suspense>
          <p className={styles.copyright}>
            © 2026 CraftSure AI. Celebrating India&apos;s craftsmanship.
          </p>
        </div>
      </main>
    </>
  );
}
