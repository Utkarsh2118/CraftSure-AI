'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  ArrowRight,
  UserCheck,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  Sparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react';

import { Header } from '@/components/layout/Header/Header';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { signInWithPassword } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { resolvePostAuthRoute } from '@/lib/auth/routing';
import styles from './page.module.css';

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawReturnUrl = searchParams.get('returnUrl');
  const redirectMessage = searchParams.get('message');
  const { syncSessionProfile } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Please enter a valid email address.');
      return;
    }

    if (!password || password.length < 6) {
      setAuthError('Password must be at least 6 characters long.');
      return;
    }

    setIsSubmitting(true);

    try {
      const { data, error } = await signInWithPassword(cleanEmail, password);

      if (error) {
        setIsSubmitting(false);
        // User-friendly error message without leaking sensitive internal details
        const msg = error.message.toLowerCase();
        if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
          setAuthError('Invalid email or password. Please check your credentials and try again.');
        } else if (msg.includes('email not confirmed')) {
          setAuthError('Your email address has not been confirmed. Please check your inbox for the confirmation link.');
        } else {
          setAuthError(error.message || 'Unable to sign in. Please verify your details and try again.');
        }
        return;
      }

      const accessToken = data.session?.access_token;
      if (!accessToken) {
        setIsSubmitting(false);
        setAuthError('Unable to establish an active session. Please try signing in again.');
        return;
      }

      // Fetch authoritative role & artisan status from backend BEFORE redirecting
      const synced = await syncSessionProfile(accessToken);
      if (!synced) {
        setIsSubmitting(false);
        setAuthError(
          'Signed in, but we could not verify your account role with the server. Please try again.',
        );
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
      setAuthError(err instanceof Error ? err.message : 'An unexpected error occurred during sign in.');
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
            Where tradition
            <br />
            meets <span>trust.</span>
          </h1>

          <p className={styles.brandDescription}>
            Discover authentic Indian handicrafts, connect
            with skilled artisans, and celebrate the beauty
            of handmade traditions.
          </p>

          <div className={styles.brandDivider} />

          <div className={styles.brandFeatures}>
            <div className={styles.brandFeature}>
              <div className={styles.featureIcon}>
                <ShieldCheck size={19} />
              </div>

              <div>
                <h3>Authentic Craftsmanship</h3>
                <p>Every craft has a story worth preserving.</p>
              </div>
            </div>

            <div className={styles.brandFeature}>
              <div className={styles.featureIcon}>
                <UserCheck size={19} />
              </div>

              <div>
                <h3>Trusted Artisan Community</h3>
                <p>Supporting the people behind every creation.</p>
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
        <div className={styles.formHeader}>
          <span className={styles.formEyebrow}>
            WELCOME BACK
          </span>

          <h2 className={styles.formTitle}>
            Sign in to your account
          </h2>

          <p className={styles.formSubtitle}>
            Enter your details to continue your journey.
          </p>
        </div>

        {redirectMessage && !authError && (
          <div
            role="status"
            style={{
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              borderRadius: 8,
              border: '1px solid #bfdbfe',
              background: '#eff6ff',
              color: '#1e40af',
              fontSize: '0.9rem',
            }}
          >
            {redirectMessage}
          </div>
        )}

        {authError && (
          <div className={styles.errorMessage} role="alert">
            <AlertCircle size={18} />
            <span>{authError}</span>
          </div>
        )}

        <GoogleButton
          label="Continue with Google"
          returnUrl={rawReturnUrl ?? undefined}
          onError={(err) => setAuthError(err)}
        />

        <div className={styles.divider}>
          <span>or continue with email</span>
        </div>

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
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
                value={email}
                disabled={isSubmitting}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className={styles.input}
              />
            </div>
          </div>

          {/* PASSWORD */}
          <div className={styles.fieldGroup}>
            <div className={styles.labelRow}>
              <label htmlFor="password" className={styles.label}>
                Password
              </label>

              <Link href="/forgot-password" className={styles.forgotLink}>
                Forgot password?
              </Link>
            </div>

            <div className={styles.inputWrapper}>
              <LockKeyhole size={18} className={styles.inputIcon} />

              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                disabled={isSubmitting}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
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

          {/* SUBMIT BUTTON */}
          <button
            type="submit"
            className={styles.submitBtn}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={18} className={styles.spinnerIcon} />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>Sign in</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>

          <div className={styles.secureNote}>
            <ShieldCheck size={16} />
            <span>Your account and information are protected.</span>
          </div>
        </form>

        <div className={styles.bottomText}>
          New to CraftSure AI?{' '}
          <Link href="/signup" className={styles.signupLink}>
            Create an account
          </Link>
        </div>
      </section>
    </div>
  );
}

export default function SignInPage() {
  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className={styles.pageContainer}>
          <Suspense fallback={<div className={styles.signInCard} />}>
            <SignInContent />
          </Suspense>
          <p className={styles.copyright}>
            © 2026 CraftSure AI. Celebrating India&apos;s craftsmanship.
          </p>
        </div>
      </main>
    </>
  );
}
