'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  RefreshCw,
  Clock,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { api, type AdminOverviewResponse } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import styles from './page.module.css';

type PendingOperation = 'ai-sync' | 'reconcile-orders' | null;

export default function PlatformAdminOverviewPage() {
  const { profile, token } = useAuth();

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmOp, setConfirmOp] = useState<PendingOperation>(null);
  const [runningOp, setRunningOp] = useState<PendingOperation>(null);
  const [opFeedback, setOpFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadOverview = useCallback(async (activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getAdminOverview(activeToken);
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || profile?.role !== 'platform_admin') return;
    let active = true;
    void api
      .getAdminOverview(token)
      .then((data) => {
        if (!active) return;
        setOverview(data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load platform overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, profile?.role]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const handleConfirmOperation = async () => {
    if (!token || !confirmOp || runningOp) return;
    const targetOp = confirmOp;
    setRunningOp(targetOp);
    setConfirmOp(null);
    setOpFeedback(null);

    try {
      if (targetOp === 'ai-sync') {
        const res = await api.syncAiProducts(token);
        const indexed = typeof res['indexedCount'] === 'number' ? res['indexedCount'] : null;
        setOpFeedback({
          message:
            indexed !== null
              ? `AI product index synchronized (${indexed} product(s) indexed).`
              : 'AI product index synchronized successfully.',
        });
      } else {
        const res = await api.reconcileExpiredAdminOrders(token, 30);
        setOpFeedback({
          message: `Expired order reconciliation completed (${res.releasedOrderIds.length} order(s) released).`,
        });
        await loadOverview(token);
      }
    } catch (err) {
      setOpFeedback({
        message: err instanceof Error ? err.message : 'Operational action failed.',
        isError: true,
      });
    } finally {
      setRunningOp(null);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="36px" width="280px" />
        <Skeleton height="140px" />
        <Skeleton height="220px" />
      </div>
    );
  }

  if (error || !overview) {
    return (
      <ErrorMessage
        title="Platform Overview Unavailable"
        message={error ?? 'Overview metrics could not be retrieved.'}
        onRetry={() => token && void loadOverview(token)}
      />
    );
  }

  const hasAnyRecords =
    overview.users.total > 0 ||
    overview.stores.total > 0 ||
    overview.products.active > 0 ||
    overview.products.pendingModeration > 0 ||
    overview.orders.total > 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Governance</p>
        <h1 className={styles.title}>
          <LayoutDashboard size={24} aria-hidden={true} /> Platform Admin Overview
        </h1>
        <p className={styles.subtitle}>
          Authoritative platform-wide aggregates from <code>/api/admin/overview</code>.
        </p>
      </header>

      {!hasAnyRecords ? (
        <EmptyState
          title="No Platform Activity Yet"
          description="User accounts, stores, products, and orders will appear here once recorded in PostgreSQL."
        />
      ) : (
        <>
          <section className={styles.kpiGrid} aria-label="Platform Aggregate Metrics">
            <article className={styles.kpiCard}>
              <span className={styles.kpiLabel}>Total Users</span>
              <p className={styles.kpiValue}>{overview.users.total}</p>
              <span className={styles.kpiSub}>
                {overview.users.byRole.buyer} buyer &bull; {overview.users.byRole.artisan} artisan
                &bull; {overview.users.byRole.store_admin} store_admin &bull;{' '}
                {overview.users.byRole.platform_admin} platform_admin
              </span>
            </article>

            <article className={styles.kpiCard}>
              <span className={styles.kpiLabel}>Stores</span>
              <p className={styles.kpiValue}>{overview.stores.total}</p>
              <span className={styles.kpiSub}>
                {overview.stores.approved} approved &bull; {overview.stores.suspended} suspended
                &bull; {overview.stores.pending} pending
              </span>
            </article>

            <article className={styles.kpiCard}>
              <span className={styles.kpiLabel}>Pending Reviews</span>
              <p className={styles.kpiValue}>
                {overview.storeApplications.pending +
                  overview.artisans.pendingVerification +
                  overview.products.pendingModeration}
              </p>
              <span className={styles.kpiSub}>
                {overview.storeApplications.pending} store apps &bull;{' '}
                {overview.artisans.pendingVerification} artisans &bull;{' '}
                {overview.products.pendingModeration} products
              </span>
            </article>

            <article className={styles.kpiCard}>
              <span className={styles.kpiLabel}>Platform Orders</span>
              <p className={styles.kpiValue}>{overview.orders.total}</p>
              <span className={styles.kpiSub}>
                {overview.orders.confirmed} confirmed &bull; {overview.orders.shipped} shipped
                &bull; {overview.orders.delivered} delivered &bull; {overview.orders.cancelled}{' '}
                cancelled
              </span>
            </article>
          </section>

          <section className={styles.panel} aria-label="Catalogue Summary">
            <h2 className={styles.panelTitle}>
              <ShieldCheck size={18} aria-hidden={true} /> Catalogue &amp; Moderation Queue
            </h2>
            <div className={styles.badgeRow}>
              <Badge variant="gi">{overview.products.active} active products</Badge>
              <Badge variant="status">{overview.products.pendingModeration} pending moderation</Badge>
              <Badge variant="category">
                {overview.artisans.pendingVerification} pending artisan verifications
              </Badge>
              <Badge variant="status">
                {overview.storeApplications.pending} pending store applications
              </Badge>
            </div>
          </section>
        </>
      )}

      <section className={styles.panel} aria-label="Platform Operational Controls">
        <h2 className={styles.panelTitle}>Operational Controls</h2>
        <p className={styles.subtitle}>
          High-impact platform operations require explicit confirmation before execution.
        </p>

        {opFeedback && (
          <div
            className={opFeedback.isError ? styles.feedbackError : styles.feedbackSuccess}
            role="status"
          >
            {opFeedback.message}
          </div>
        )}

        {confirmOp && (
          <div className={styles.confirmBox} role="alertdialog" aria-label="Confirm operational action">
            <div className={styles.confirmText}>
              <AlertTriangle size={18} aria-hidden={true} />
              <span>
                {confirmOp === 'ai-sync'
                  ? 'Confirm synchronizing active approved product images to the AI FAISS index?'
                  : 'Confirm reconciling expired pending Razorpay orders (30-minute TTL) and releasing reserved stock?'}
              </span>
            </div>
            <div className={styles.confirmActions}>
              <Button
                type="button"
                size="sm"
                isLoading={runningOp !== null}
                onClick={() => void handleConfirmOperation()}
              >
                {confirmOp === 'ai-sync' ? 'Confirm AI Sync' : 'Confirm Reconciliation'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={runningOp !== null}
                onClick={() => setConfirmOp(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className={styles.actionsRow}>
          <Button
            type="button"
            variant="secondary"
            leftIcon={<RefreshCw size={16} aria-hidden={true} />}
            isLoading={runningOp === 'ai-sync'}
            disabled={runningOp !== null}
            onClick={() => {
              setOpFeedback(null);
              setConfirmOp('ai-sync');
            }}
          >
            Synchronize AI Product Index
          </Button>

          <Button
            type="button"
            variant="secondary"
            leftIcon={<Clock size={16} aria-hidden={true} />}
            isLoading={runningOp === 'reconcile-orders'}
            disabled={runningOp !== null}
            onClick={() => {
              setOpFeedback(null);
              setConfirmOp('reconcile-orders');
            }}
          >
            Reconcile Expired Pending Orders
          </Button>
        </div>
      </section>
    </div>
  );
}
