'use client';

import React, { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, Store } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { sanitizeReturnUrl } from '@/lib/auth/routing';
import { api, type StoreMembershipSummary } from '@/lib/api/client';
import { StoreShell, StoreStudioProvider } from '@/components/dashboard/StoreShell';
import { Button } from '@/components/ui/Button/Button';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';

export default function StoreDashboardLayout({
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

  const [stores, setStores] = useState<StoreMembershipSummary[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isPlatformAdmin = profile?.role === 'platform_admin';
  const needsStoreCheck = !authLoading && !!user && !!token && !!profile && !isPlatformAdmin;
  const isCheckingStores = authLoading || (needsStoreCheck && checkedToken !== token);

  const loadMyStores = useCallback(async (activeToken: string) => {
    try {
      const list = await api.getMyStores(activeToken);
      setLoadError(null);
      setStores(list);
      setSelectedStoreId((prev) => {
        if (prev && list.some((s) => s.storeId === prev)) {
          return prev;
        }
        return list[0]?.storeId ?? null;
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to verify your store memberships.',
      );
    } finally {
      setCheckedToken(activeToken);
    }
  }, []);

  useEffect(() => {
    if (!hasMounted || authLoading) return;

    if (!user) {
      const safeReturn = sanitizeReturnUrl(pathname) ?? '/store/dashboard';
      router.replace(`/auth/sign-in?returnUrl=${encodeURIComponent(safeReturn)}`);
      return;
    }

    if (!token || !profile || isPlatformAdmin) {
      return;
    }

    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadMyStores(token);
    });
    return () => {
      active = false;
    };
  }, [hasMounted, authLoading, user, token, profile, isPlatformAdmin, router, pathname, loadMyStores]);

  if (!hasMounted || authLoading || isCheckingStores) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 680, margin: '0 auto', display: 'grid', gap: 16 }}>
          <Skeleton height="32px" width="240px" />
          <Skeleton height="120px" />
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.95rem', margin: 0 }}>
            Verifying active store memberships...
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

  if (isPlatformAdmin) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
          <AlertTriangle size={28} aria-hidden={true} />
          <h1 style={{ margin: 0 }}>Store Workspace Restricted</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Platform administrators use the dedicated Platform Admin console and cannot enter
            tenant-scoped Store Admin routes.
          </p>
          <Link href="/admin">
            <Button type="button" rightIcon={<ArrowRight size={16} aria-hidden={true} />}>
              Go to Platform Admin Console
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  if (loadError) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
          <AlertTriangle size={28} aria-hidden={true} />
          <h1 style={{ margin: 0 }}>Store Access Verification Failed</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>{loadError}</p>
          <Button type="button" onClick={() => token && void loadMyStores(token)}>
            Retry
          </Button>
        </div>
      </main>
    );
  }

  const activeStore = stores.find((s) => s.storeId === selectedStoreId) ?? stores[0] ?? null;

  if (!activeStore) {
    return (
      <main id="main-content" className="container" style={{ padding: '64px 24px' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: 16 }}>
          <Store size={28} aria-hidden={true} />
          <h1 style={{ margin: 0 }}>No Active Approved Store Membership</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            You do not currently have an active membership in an approved CraftSure store. Submit a
            store application or ask your store owner for an active assignment.
          </p>
          <Link href="/browse">
            <Button type="button" variant="secondary">
              Return to Marketplace
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <StoreStudioProvider
      stores={stores}
      activeStore={activeStore}
      setActiveStoreId={setSelectedStoreId}
      refreshStores={() => (token ? loadMyStores(token) : Promise.resolve())}
    >
      <StoreShell stores={stores} activeStore={activeStore} onSelectStore={setSelectedStoreId}>
        {children}
      </StoreShell>
    </StoreStudioProvider>
  );
}
