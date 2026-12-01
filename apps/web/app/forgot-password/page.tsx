'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Mail,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';

import { Header } from '@/components/layout/Header/Header';
import { resetPasswordForEmail } from '@/lib/supabase/client';
import styles from './page.module.css';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    setIsSubmitting(true);

    try {
      const { error } = await resetPasswordForEmail(cleanEmail);

      if (error) {
        setIsSubmitting(false);
        setErrorMessage(error.message || 'Unable to request password recovery. Please try again.');
        return;
      }

      // Always show generic privacy-safe confirmation regardless of whether email exists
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
    <>
      <Header />

      <main className={styles.main} id="main-content">
        <div className={styles.pageContainer}>
          <div className={styles.card}>
            {/* LEFT BRAND PANEL */}
            <section className={styles.brandPanel}>
              <div className={styles.brandContent}>
                <div className={styles.brandBadge}>
                  <Sparkles size={15} />
                  <span>ACCOUNT RECOVERY</span>
                </div>

                <h1 className={styles.brandTitle}>
                  Restore your
                  <br />
                  <span>access.</span>
                </h1>

                <p className={styles.brandDescription}>
                  CraftSure AI protects your artisanal heritage journey with secure,
                  encrypted credentials. Request a recovery link to safely reset your password.
                </p>
              </div>

              <div className={styles.brandFooter}>
                <span>CRAFTSURE AI</span>
                <span>Security & Provenance</span>
              </div>
            </section>

            {/* RIGHT FORM / CONFIRMATION PANEL */}
            <section className={styles.formPanel}>
              {isSuccess ? (
                <div className={styles.successBox}>
                  <div className={styles.successIcon}>
                    <CheckCircle2 size={36} />
                  </div>

                  <span className={styles.formEyebrow}>CHECK YOUR INBOX</span>

                  <h2 className={styles.successTitle}>Password recovery sent</h2>

                  <p className={styles.successDescription}>
                    If an account is associated with <strong>{email.trim()}</strong>, we have
                    sent secure instructions to reset your password. Please check your inbox and
                    spam folder.
                  </p>

                  <Link href="/auth/sign-in" className={styles.backLink}>
                    <ArrowLeft size={16} />
                    <span>Return to sign in</span>
                  </Link>
                </div>
              ) : (
                <>
                  <div className={styles.formHeader}>
                    <span className={styles.formEyebrow}>PASSWORD RECOVERY</span>
                    <h2 className={styles.formTitle}>Forgot your password?</h2>
                    <p className={styles.formSubtitle}>
                      Enter the email address registered with your account and we will send you a
                      secure password reset link.
                    </p>
                  </div>

                  {errorMessage && (
                    <div className={styles.errorMessage} role="alert">
                      <AlertCircle size={18} />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className={styles.form} noValidate>
                    <div className={styles.fieldGroup}>
                      <label htmlFor="recovery-email" className={styles.label}>
                        Email address
                      </label>

                      <div className={styles.inputWrapper}>
                        <Mail size={18} className={styles.inputIcon} />
                        <input
                          id="recovery-email"
                          type="email"
                          required
                          autoComplete="email"
                          disabled={isSubmitting}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className={styles.input}
                        />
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
                          <span>Sending recovery link...</span>
                        </>
                      ) : (
                        <>
                          <span>Send recovery email</span>
                          <ArrowRight size={18} />
                        </>
                      )}
                    </button>
                  </form>

                  <div className={styles.bottomText}>
                    Remember your password?
                    <Link href="/auth/sign-in" className={styles.bottomLink}>
                      Back to sign in
                    </Link>
                  </div>
                </>
              )}
            </section>
          </div>

          <p className={styles.copyright}>
            © 2026 CraftSure AI. Celebrating India&apos;s craftsmanship.
          </p>
        </div>
      </main>
    </>
  );
}
