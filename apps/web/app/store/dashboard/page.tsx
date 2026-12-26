'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { LayoutDashboard, Info, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import {
  api,
  type StoreOwnedProduct,
  type StoreListingItem,
  type StoreOrderSummary,
} from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import styles from './storeDashboard.module.css';

export default function StoreOverviewPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;

  const [products, setProducts] = useState<StoreOwnedProduct[]>([]);
  const [listings, setListings] = useState<StoreListingItem[]>([]);
  const [orders, setOrders] = useState<StoreOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const [prods, listItems, storeOrders] = await Promise.all([
        api.getStoreProducts(storeId, activeToken),
        api.getStoreListings(storeId, activeToken),
        api.getStoreOrders(storeId, activeToken),
      ]);
      setProducts(prods);
      setListings(listItems);
      setOrders(storeOrders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOverview(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, loadOverview]);

  if (!activeStore) return null;

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="36px" width="260px" />
        <Skeleton height="120px" />
        <Skeleton height="220px" />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorMessage
        title="Store Overview Unavailable"
        message={error}
        onRetry={() => token && void loadOverview(activeStore.storeId, token)}
      />
    );
  }

  const activeListings = listings.filter((l) => l.listingStatus === 'active').length;
  const totalInventoryUnits = listings.reduce((sum, l) => sum + l.stockCount, 0);
  const lowStockCount = listings.filter(
    (l) => l.listingStatus !== 'archived' && l.stockCount <= 5,
  ).length;
  const pendingShipmentOrders = orders.filter((o) =>
    o.lineItems.some((item) => item.fulfillmentStatus === 'confirmed'),
  ).length;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Store Workspace</p>
        <h1 className={styles.title}>
          <LayoutDashboard size={24} aria-hidden={true} /> {activeStore.name}
        </h1>
        <p className={styles.subtitle}>
          Active role: <strong>{activeStore.memberRole}</strong> &bull; {activeStore.locationCity},{' '}
          {activeStore.locationState}
        </p>
      </header>

      <div className={styles.noticeBox} role="note">
        <Info size={18} aria-hidden={true} />
        <span>
          <strong>Data Scope:</strong> Metrics below are computed strictly from real{' '}
          <code>/api/store/{activeStore.storeId}</code> data. Advanced settlement and traffic
          charts are deferred until dedicated analytics APIs are implemented.
        </span>
      </div>

      <section className={styles.kpiGrid} aria-label="Store Operational Summary">
        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Store-Owned Products</span>
          <p className={styles.kpiValue}>{products.length}</p>
          <span className={styles.kpiSub}>Owned directly by this store</span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Active Listings</span>
          <p className={styles.kpiValue}>{activeListings}</p>
          <span className={styles.kpiSub}>Out of {listings.length} total listings</span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Inventory Units</span>
          <p className={styles.kpiValue}>{totalInventoryUnits}</p>
          <span className={styles.kpiSub}>{lowStockCount} listing(s) at &le; 5 units</span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Store Orders</span>
          <p className={styles.kpiValue}>{orders.length}</p>
          <span className={styles.kpiSub}>{pendingShipmentOrders} awaiting store shipment</span>
        </article>
      </section>

      <section className={styles.panel} aria-label="Recent Store Orders">
        <div className={styles.rowActions} style={{ justifyContent: 'space-between' }}>
          <h2 className={styles.panelTitle}>Recent Store Orders</h2>
          <Link href="/store/dashboard/orders">
            <Button type="button" variant="secondary" rightIcon={<ArrowRight size={14} />}>
              Manage Orders
            </Button>
          </Link>
        </div>

        {orders.length === 0 ? (
          <p className={styles.subtitle}>No store-attributed orders yet.</p>
        ) : (
          <ul className={styles.list}>
            {orders.slice(0, 5).map((order) => (
              <li key={order.id} className={styles.cardRow}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>{order.id}</span>
                  <span className={styles.rowMeta}>
                    {formatDate(order.createdAt)} &bull; {order.shippingDestination.city},{' '}
                    {order.shippingDestination.state}
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <Badge variant="status">{order.orderStatus}</Badge>
                  <strong>{formatPaise(order.storeSubtotalInPaise)}</strong>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
