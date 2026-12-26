'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, Lock } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { sanitizeReturnUrl } from '@/lib/auth/routing';
import { PlatformAdminShell } from '@/components/dashboard/PlatformAdminShell';
import { Button } from '@/components/ui/Button/Button';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';

export default function PlatformAdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile, isLoading: authLoading, profileError, refreshProfile } = useAuth();
  const hasMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!hasMounted || authLoading) return;
    if (!user) {
      const safeReturn = sanitizeReturnUrl(pathname) ?? '/admin';
      router.replace(`/auth/sign-in?returnUrl=${encodeURIComponent(safeReturn)}`);
    }
  }, [hasMounted, authLoading, user, router, pathname]);

  if (!hasMounted || authLoading) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 680, margin: '0 auto', display: 'grid', gap: 16 }}>
          <Skeleton height="32px" width="260px" />
          <Skeleton height="120px" />
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.95rem', margin: 0 }}>
            Verifying platform administrator credentials...
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return null;
  }

  if (!profile || profileError) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
          <AlertTriangle size={28} aria-hidden={true} />
          <h1 style={{ margin: 0 }}>Account Verification Unavailable</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            {profileError ?? 'Could not verify your authenticated profile.'}
          </p>
          <Button type="button" onClick={() => void refreshProfile()}>
            Retry Verification
          </Button>
        </div>
      </main>
    );
  }

  if (profile.role !== 'platform_admin') {
    const fallbackHref = profile.role === 'store_admin' ? '/store/dashboard' : '/browse';
    const fallbackLabel =
      profile.role === 'store_admin' ? 'Go to Store Studio' : 'Return to Marketplace';

    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
          <Lock size={28} aria-hidden={true} />
          <h1 style={{ margin: 0 }}>Access Denied</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Exact <code>platform_admin</code> authorization is required to access the Platform Admin
            governance console. Store Admin, Artisan, and Buyer accounts are not permitted here.
          </p>
          <Link href={fallbackHref}>
            <Button type="button" variant="secondary">
              {fallbackLabel}
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <PlatformAdminShell displayName={profile.displayName || profile.email}>
      {children}
    </PlatformAdminShell>
  );
}
