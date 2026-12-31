'use client';

import React, { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import { sanitizeReturnUrl } from '@/lib/auth/routing';
import { api } from '@/lib/api/client';
import { ArtisanShell, ArtisanStudioProvider } from '@/components/dashboard/ArtisanShell';
import { Button } from '@/components/ui/Button/Button';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';

export default function ArtisanDashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();
  const hasMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const [verifiedProfile, setVerifiedProfile] = useState<ArtisanProfile | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const needsBackendCheck = !authLoading && !!user && !!token && profile?.role === 'artisan';
  const isCheckingStatus = authLoading || (needsBackendCheck && checkedToken !== token);

  const refreshStudioProfile = useCallback(async () => {
    if (!token) return;
    const fetched = await api.getMyArtisanProfile(token);
    if (fetched && fetched.approvalStatus === 'approved') {
      setVerifiedProfile(fetched);
    }
    await refreshProfile();
  }, [token, refreshProfile]);

  useEffect(() => {
    if (!hasMounted || authLoading) return;

    if (!user) {
      const safeReturn = sanitizeReturnUrl(pathname) ?? '/artisan/dashboard';
      router.replace(`/auth/sign-in?returnUrl=${encodeURIComponent(safeReturn)}`);
      return;
    }

    if (!token || !profile || profile.role !== 'artisan') {
      return;
    }

    let mounted = true;
    async function verifyArtisanStudioAccess(activeToken: string) {
      try {
        const fetched = await api.getMyArtisanProfile(activeToken);
        if (!mounted) return;

        if (!fetched || fetched.approvalStatus !== 'approved') {
          setCheckedToken(activeToken);
          router.replace('/artisan/apply');
          return;
        }

        setStatusError(null);
        setVerifiedProfile(fetched);
      } catch (err) {
        if (!mounted) return;
        setStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to verify your artisan studio approval status with the server.',
        );
      } finally {
        if (mounted) {
          setCheckedToken(activeToken);
        }
      }
    }

    void verifyArtisanStudioAccess(token);
    return () => {
      mounted = false;
    };
  }, [hasMounted, authLoading, user, token, profile, router, pathname]);

  if (!hasMounted || authLoading || isCheckingStatus) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 680, margin: '0 auto', display: 'grid', gap: 16 }}>
          <Skeleton height="32px" width="240px" />
          <Skeleton height="120px" />
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.95rem', margin: 0 }}>
            Verifying artisan studio credentials...
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return null;
  }

  if (profileError || statusError) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div
          role="alert"
          style={{
            maxWidth: 600,
            margin: '0 auto',
            padding: 32,
            borderRadius: 'var(--radius-xl)',
            backgroundColor: 'var(--color-error-light)',
            border: '1px solid #f5c2bd',
            textAlign: 'center',
          }}
        >
          <AlertTriangle
            size={40}
            style={{ color: 'var(--color-error)', margin: '0 auto 12px' }}
            aria-hidden={true}
          />
          <h1 style={{ fontSize: 'var(--text-2xl)', marginBottom: 10 }}>Verification Unavailable</h1>
          <p style={{ margin: '0 auto 20px', fontSize: 'var(--text-sm)' }}>
            {profileError || statusError}
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Button type="button" onClick={() => void refreshProfile()}>
              Retry Verification
            </Button>
            <Link href="/browse">Return to Catalogue</Link>
          </div>
        </div>
      </main>
    );
  }

  if (
    profile?.role !== 'artisan' ||
    !verifiedProfile ||
    verifiedProfile.approvalStatus !== 'approved'
  ) {
    const isAdmin = profile?.role === 'store_admin' || profile?.role === 'platform_admin';
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div
          role="alert"
          style={{
            maxWidth: 600,
            margin: '0 auto',
            padding: 32,
            borderRadius: 'var(--radius-xl)',
            backgroundColor: '#ffffff',
            border: '1px solid var(--color-surface-2)',
            textAlign: 'center',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <AlertTriangle
            size={40}
            style={{ color: 'var(--color-error)', margin: '0 auto 12px' }}
            aria-hidden={true}
          />
          <h1 style={{ fontSize: 'var(--text-2xl)', marginBottom: 10 }}>Access Denied</h1>
          <p style={{ margin: '0 auto 20px', fontSize: 'var(--text-sm)' }}>
            Artisan Studio is restricted to approved artisan workshops verified by CraftSure AI.
          </p>
          <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
            {isAdmin ? (
              <Link href="/admin">
                Go to Admin Console <ArrowRight size={15} style={{ display: 'inline' }} />
              </Link>
            ) : (
              <Link href="/artisan/apply">
                View Application Status / Apply{' '}
                <ArrowRight size={15} style={{ display: 'inline' }} />
              </Link>
            )}
            <Link href="/browse">Browse Crafts</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <ArtisanStudioProvider
      artisanProfile={verifiedProfile}
      refreshStudioProfile={refreshStudioProfile}
    >
      <ArtisanShell artisanProfile={verifiedProfile}>{children}</ArtisanShell>
    </ArtisanStudioProvider>
  );
}
