'use client';

import { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, Info } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api, type StoreAuthorizationSummary } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatDate } from '@/lib/utils/date';
import styles from '../storeDashboard.module.css';

export default function StoreAuthorizationsPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;
  const canView =
    activeStore?.memberRole === 'owner' || activeStore?.memberRole === 'manager';

  const [authorizations, setAuthorizations] = useState<StoreAuthorizationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAuthorizations = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getStoreAuthorizations(storeId, activeToken);
      setAuthorizations(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store authorizations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore || !canView) {
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadAuthorizations(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, canView, loadAuthorizations]);

  if (!activeStore) return null;

  if (!canView) {
    return (
      <ErrorMessage
        title="Authorizations Restricted"
        message="Only store owners and managers can view artisan-store authorizations."
      />
    );
  }

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="36px" width="240px" />
        <Skeleton height="220px" />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorMessage
        title="Authorizations Unavailable"
        message={error}
        onRetry={() => token && void loadAuthorizations(activeStore.storeId, token)}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Artisan Consent</p>
        <h1 className={styles.title}>
          <ShieldCheck size={24} aria-hidden={true} /> Artisan Authorizations
        </h1>
        <p className={styles.subtitle}>
          Artisan consent is granted, confirmed, and revoked exclusively by the owning artisan.
          Stores cannot manufacture or override artisan consent.
        </p>
      </header>

      <div className={styles.noticeBox} role="note">
        <Info size={18} aria-hidden={true} />
        <span>
          <strong>Ownership &amp; Provenance:</strong> An active authorization permits listing the
          covered artisan product(s) in <strong>{activeStore.name}</strong> without transferring
          product ownership or provenance certificates.
        </span>
      </div>

      <section className={styles.panel} aria-label="Authorization Records">
        <h2 className={styles.panelTitle}>Authorizations ({authorizations.length})</h2>
        {authorizations.length === 0 ? (
          <EmptyState
            title="No Artisan Authorizations"
            description="Artisan-granted store authorizations will appear here."
          />
        ) : (
          <ul className={styles.list}>
            {authorizations.map((auth) => (
              <li key={auth.id} className={styles.cardRow}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>Artisan: {auth.artisanId}</span>
                  <span className={styles.rowMeta}>
                    Scope: {auth.productId ? `Product ${auth.productId}` : 'All Eligible Products'}{' '}
                    &bull; Updated: {formatDate(auth.updatedAt)}
                    {auth.expiresAt ? ` • Expires: ${formatDate(auth.expiresAt)}` : ''}
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <Badge variant="status">{auth.status}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
