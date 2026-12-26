'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Award,
  MapPin,
  Package,
  ShoppingBag,
  ArrowRight,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import { api, type ArtisanOrderSummary, type ModeratedProduct } from '@/lib/api/client';
import { useArtisanStudio } from '@/components/dashboard/ArtisanShell';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import styles from './page.module.css';

export default function ArtisanDashboardPage() {
  const router = useRouter();
  const studio = useArtisanStudio();
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();

  const [standaloneProfile, setStandaloneProfile] = useState<ArtisanProfile | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [products, setProducts] = useState<ModeratedProduct[]>([]);
  const [recentOrders, setRecentOrders] = useState<ArtisanOrderSummary[]>([]);
  const [totalOrders, setTotalOrders] = useState<number>(0);
  const [dataLoading, setDataLoading] = useState<boolean>(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const activeArtisanProfile = studio?.artisanProfile ?? standaloneProfile;

  const needsStandaloneCheck =
    !studio && !authLoading && !!user && !!token && profile?.role === 'artisan';
  const isCheckingStandalone =
    !studio && (authLoading || (needsStandaloneCheck && checkedToken !== token));

  useEffect(() => {
    if (studio || authLoading) return;

    if (!user) {
      router.replace('/auth/sign-in?returnUrl=/artisan/dashboard');
      return;
    }

    if (!token || !profile || profile.role !== 'artisan') {
      return;
    }

    let mounted = true;
    async function verifyAccess(activeToken: string) {
      try {
        const fetched = await api.getMyArtisanProfile(activeToken);
        if (!mounted) return;

        if (!fetched || fetched.approvalStatus !== 'approved') {
          setCheckedToken(activeToken);
          router.replace('/artisan/apply');
          return;
        }

        setStatusError(null);
        setStandaloneProfile(fetched);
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

    void verifyAccess(token);
    return () => {
      mounted = false;
    };
  }, [studio, authLoading, user, token, profile, router]);

  const loadOverviewData = useCallback(async (activeToken: string) => {
    setDataLoading(true);
    setDataError(null);
    try {
      const [myProducts, ordersPage] = await Promise.all([
        api.getMyProducts(activeToken),
        api.getArtisanOrders(activeToken, { page: 1, pageSize: 5 }),
      ]);
      setProducts(myProducts);
      setRecentOrders(ordersPage.items);
      setTotalOrders(ordersPage.total);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Unable to load your artisan studio overview.',
      );
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeArtisanProfile || activeArtisanProfile.approvalStatus !== 'approved') {
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOverviewData(token);
    });
    return () => {
      active = false;
    };
  }, [token, activeArtisanProfile, loadOverviewData]);

  if (isCheckingStandalone) {
    return (
      <div className={styles.loadingState}>
        <Skeleton height="36px" width="260px" />
        <Skeleton height="120px" />
        <p className={styles.mutedText}>Verifying artisan studio credentials...</p>
      </div>
    );
  }

  if (!studio && !user) {
    return null;
  }

  if (!studio && (profileError || statusError)) {
    return (
      <ErrorMessage
        title="Verification Unavailable"
        message={profileError || statusError || 'Unable to verify artisan credentials.'}
        onRetry={() => void refreshProfile()}
      />
    );
  }

  if (
    !studio &&
    (profile?.role !== 'artisan' ||
      !activeArtisanProfile ||
      activeArtisanProfile.approvalStatus !== 'approved')
  ) {
    const isAdmin = profile?.role === 'store_admin' || profile?.role === 'platform_admin';
    return (
      <div role="alert" className={styles.deniedBox}>
        <AlertTriangle size={40} className={styles.deniedIcon} aria-hidden={true} />
        <h1 className={styles.deniedTitle}>Access Denied</h1>
        <p className={styles.deniedText}>
          Artisan Studio is restricted to approved artisan workshops verified by CraftSure AI.
        </p>
        <div className={styles.actions}>
          {isAdmin ? (
            <Link href="/admin" className={styles.primaryLink}>
              Go to Admin Console <ArrowRight size={16} aria-hidden={true} />
            </Link>
          ) : (
            <Link href="/artisan/apply" className={styles.primaryLink}>
              View Application Status / Apply <ArrowRight size={16} aria-hidden={true} />
            </Link>
          )}
          <Link href="/browse" className={styles.secondaryLink}>
            Browse Crafts
          </Link>
        </div>
      </div>
    );
  }

  if (!activeArtisanProfile) {
    return null;
  }

  const totalProducts = products.length;
  const activeProducts = products.filter((p) => p.status === 'active').length;
  const pendingProducts = products.filter((p) => p.status === 'draft').length;
  const rejectedProducts = products.filter((p) => p.status === 'archived').length;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div>
            <p className={styles.eyebrow}>Artisan Studio Overview</p>
            <h1 className={styles.title}>{activeArtisanProfile.shopName}</h1>
            <p className={styles.subtitle}>
              {activeArtisanProfile.bio ||
                'Manage your verified craft catalogue, moderation status, and incoming orders.'}
            </p>
          </div>
          <Link href="/artisan/dashboard/products" className={styles.primaryLink}>
            Manage Products <ArrowRight size={16} aria-hidden={true} />
          </Link>
        </div>

        <div className={styles.badgeRow}>
          <Badge variant="status">
            <ShieldCheck size={13} aria-hidden={true} /> Store Approved
          </Badge>
          <Badge variant="category">
            <Award size={13} aria-hidden={true} /> Tier:{' '}
            {activeArtisanProfile.verificationTier.replace(/_/g, ' ')}
          </Badge>
          <Badge variant="gi">
            GI Status: {activeArtisanProfile.giAuthorizationStatus.replace(/_/g, ' ')}
          </Badge>
          <span className={styles.locationChip}>
            <MapPin size={14} aria-hidden={true} />
            {activeArtisanProfile.location.city}, {activeArtisanProfile.location.state}
            {activeArtisanProfile.clusterOrVillage
              ? ` (${activeArtisanProfile.clusterOrVillage})`
              : ''}
          </span>
        </div>
      </header>

      {dataError ? (
        <ErrorMessage
          title="Could not load studio metrics"
          message={dataError}
          onRetry={() => token && void loadOverviewData(token)}
        />
      ) : dataLoading ? (
        <section className={styles.kpiGrid} aria-label="Loading studio metrics">
          <Skeleton height="104px" />
          <Skeleton height="104px" />
          <Skeleton height="104px" />
          <Skeleton height="104px" />
          <Skeleton height="104px" />
        </section>
      ) : (
        <>
          <section className={styles.kpiGrid} aria-label="Workshop Summary Metrics">
            <article className={styles.kpiCard}>
              <div className={styles.kpiHeader}>
                <span className={styles.kpiLabel}>Total Products</span>
                <Package size={18} className={styles.kpiIcon} aria-hidden={true} />
              </div>
              <p className={styles.kpiValue}>{totalProducts}</p>
            </article>

            <article className={styles.kpiCard}>
              <div className={styles.kpiHeader}>
                <span className={styles.kpiLabel}>Active / Published</span>
                <CheckCircle2 size={18} className={styles.kpiIconSuccess} aria-hidden={true} />
              </div>
              <p className={styles.kpiValue}>{activeProducts}</p>
            </article>

            <article className={styles.kpiCard}>
              <div className={styles.kpiHeader}>
                <span className={styles.kpiLabel}>Pending Moderation</span>
                <Clock size={18} className={styles.kpiIconWarning} aria-hidden={true} />
              </div>
              <p className={styles.kpiValue}>{pendingProducts}</p>
            </article>

            <article className={styles.kpiCard}>
              <div className={styles.kpiHeader}>
                <span className={styles.kpiLabel}>Rejected / Archived</span>
                <XCircle size={18} className={styles.kpiIconError} aria-hidden={true} />
              </div>
              <p className={styles.kpiValue}>{rejectedProducts}</p>
            </article>

            <article className={styles.kpiCard}>
              <div className={styles.kpiHeader}>
                <span className={styles.kpiLabel}>Total Orders</span>
                <ShoppingBag size={18} className={styles.kpiIcon} aria-hidden={true} />
              </div>
              <p className={styles.kpiValue}>{totalOrders}</p>
            </article>
          </section>

          <div className={styles.splitGrid}>
            <section className={styles.panel} aria-label="Verification Credentials">
              <h2 className={styles.panelTitle}>
                <Award size={18} aria-hidden={true} /> Verification &amp; Craft Identity
              </h2>
              <dl className={styles.detailList}>
                <div className={styles.detailRow}>
                  <dt>Specializations</dt>
                  <dd>
                    {activeArtisanProfile.craftSpecializations.join(', ') || 'Traditional Craft'}
                  </dd>
                </div>
                <div className={styles.detailRow}>
                  <dt>Pehchan Card</dt>
                  <dd>{activeArtisanProfile.artisanPehchanCardNumber ?? 'Not submitted'}</dd>
                </div>
                <div className={styles.detailRow}>
                  <dt>GI Authorized User No</dt>
                  <dd>{activeArtisanProfile.giAuthorizedUserNumber ?? 'Not submitted'}</dd>
                </div>
                {activeArtisanProfile.approvalNote && (
                  <div className={styles.detailRow}>
                    <dt>Reviewer Note</dt>
                    <dd>{activeArtisanProfile.approvalNote}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section className={styles.panel} aria-label="Recent Orders">
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>
                  <ShoppingBag size={18} aria-hidden={true} /> Recent Orders
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => token && void loadOverviewData(token)}
                >
                  Refresh
                </Button>
              </div>

              {recentOrders.length === 0 ? (
                <EmptyState
                  title="No orders received yet"
                  description="When buyers purchase your published craft pieces, their fulfilment summaries will appear here."
                />
              ) : (
                <ul className={styles.orderList}>
                  {recentOrders.map((order) => (
                    <li key={order.id} className={styles.orderItem}>
                      <div className={styles.orderMain}>
                        <span className={styles.orderId}>{order.id}</span>
                        <span className={styles.orderMeta}>
                          {order.shippingDestination.city}, {order.shippingDestination.state} &bull;{' '}
                          {order.lineItems.reduce((sum, li) => sum + li.quantity, 0)} item(s) &bull;{' '}
                          {formatDate(order.createdAt)}
                        </span>
                      </div>
                      <div className={styles.orderRight}>
                        <span className={styles.orderAmount}>
                          {formatPaise(order.artisanSubtotalInPaise)}
                        </span>
                        <Badge variant="status">{order.status}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
