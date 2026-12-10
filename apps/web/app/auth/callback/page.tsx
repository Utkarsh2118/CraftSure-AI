'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Sparkles, AlertCircle, ArrowRight } from 'lucide-react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { resolvePostAuthRoute } from '@/lib/auth/routing';
import { Header } from '@/components/layout/Header/Header';
import styles from './page.module.css';

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { syncSessionProfile } = useAuth();
  const oauthError = searchParams.get('error');
  const errorDescription = searchParams.get('error_description');
  const supabaseAvailable = typeof window === 'undefined' || !!getSupabaseBrowserClient();
  const initialError = oauthError
    ? errorDescription || 'Google authentication was not completed. Please try signing in again.'
    : !supabaseAvailable
      ? 'Authentication service is not configured. Please ensure Supabase environment variables are set.'
      : null;

  const [statusMessage, setStatusMessage] = useState('Verifying your authentication session...');
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  useEffect(() => {
    if (initialError) {
      return;
    }

    const rawReturnUrl = searchParams.get('returnUrl');
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return;
    }

    let isMounted = true;
    let settled = false;
    let authSubscription: { unsubscribe: () => void } | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    function clearPendingAuthResources() {
      if (authSubscription) {
        authSubscription.unsubscribe();
        authSubscription = null;
      }
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    }

    async function completeRedirect(accessToken: string, eventType?: string) {
      if (settled || !isMounted) return;
      settled = true;
      clearPendingAuthResources();

      // Preserve Supabase password reset recovery flow
      if (eventType === 'PASSWORD_RECOVERY' || rawReturnUrl === '/auth/reset-password') {
        setStatusMessage('Recovery session verified! Redirecting to reset password...');
        router.replace('/auth/reset-password');
        return;
      }

      setStatusMessage('Verifying account role and permissions...');
      const synced = await syncSessionProfile(accessToken);
      if (!isMounted) return;

      if (!synced) {
        setErrorMessage(
          'Authentication succeeded, but we could not verify your account profile with the server. Please try signing in again.',
        );
        return;
      }

      const targetRoute = resolvePostAuthRoute({
        role: synced.profile.role,
        artisanStatus: synced.artisanProfile?.approvalStatus ?? null,
        returnUrl: rawReturnUrl,
      });

      setStatusMessage('Authentication verified! Redirecting to CraftSure AI...');
      router.replace(targetRoute);
    }

    async function processAuth() {
      try {
        setStatusMessage('Establishing secure CraftSure AI session...');
        const { data, error: sessionError } = await supabase!.auth.getSession();

        if (!isMounted) return;

        if (sessionError) {
          setErrorMessage(sessionError.message);
          return;
        }

        if (data.session?.access_token) {
          await completeRedirect(data.session.access_token);
        } else {
          // If session is still propagating, listen for state change event
          const {
            data: { subscription },
          } = supabase!.auth.onAuthStateChange(async (event, newSession) => {
            if (!isMounted) {
              subscription.unsubscribe();
              return;
            }
            if (
              (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') &&
              newSession?.access_token
            ) {
              subscription.unsubscribe();
              authSubscription = null;
              if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
              }
              await completeRedirect(newSession.access_token, event);
            }
          });
          authSubscription = subscription;

          // Fail safely if no session arrives within timeout rather than blindly redirecting
          timeoutId = setTimeout(() => {
            subscription.unsubscribe();
            authSubscription = null;
            timeoutId = null;
            if (isMounted && !settled) {
              setErrorMessage(
                'Your authentication session could not be verified or has expired. Please try signing in again.',
              );
            }
          }, 5000);
        }
      } catch (err) {
        if (isMounted) {
          setErrorMessage(
            err instanceof Error ? err.message : 'An unexpected error occurred during login.',
          );
        }
      }
    }

    void processAuth();

    return () => {
      isMounted = false;
      clearPendingAuthResources();
    };
  }, [initialError, router, searchParams, syncSessionProfile]);

  return (
    <div className={styles.card}>
      {errorMessage ? (
        <div className={styles.errorContent}>
          <div className={styles.errorIcon}>
            <AlertCircle size={36} />
          </div>
          <span className={styles.eyebrow}>AUTHENTICATION FAILED</span>
          <h1 className={styles.title}>Could not complete Sign-In</h1>
          <p className={styles.description}>{errorMessage}</p>

          <Link href="/auth/sign-in" className={styles.retryBtn}>
            <span>Return to Sign In</span>
            <ArrowRight size={18} />
          </Link>
        </div>
      ) : (
        <div className={styles.loadingContent}>
          <div className={styles.spinnerWrapper}>
            <Sparkles size={32} className={styles.sparkleIcon} />
            <div className={styles.spinner} />
          </div>
          <span className={styles.eyebrow}>CRAFTSURE AI HERITAGE AUTH</span>
          <h1 className={styles.title}>Connecting your account</h1>
          <p className={styles.description}>{statusMessage}</p>
        </div>
      )}
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className={styles.container}>
          <Suspense
            fallback={
              <div className={styles.card}>
                <div className={styles.loadingContent}>
                  <div className={styles.spinnerWrapper}>
                    <div className={styles.spinner} />
                  </div>
                  <h1 className={styles.title}>Loading session...</h1>
                </div>
              </div>
            }
          >
            <CallbackHandler />
          </Suspense>
        </div>
      </main>
    </>
  );
}
