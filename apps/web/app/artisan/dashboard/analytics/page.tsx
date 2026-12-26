'use client';

import { useEffect, useState, useCallback } from 'react';
import { BarChart3, IndianRupee, Package, AlertTriangle, Info } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  api,
  type ArtisanOrderSummary,
  type ModeratedProduct,
} from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import styles from './page.module.css';

const LOW_STOCK_THRESHOLD = 3;
const MAX_ANALYTICS_PAGES = 5;

export default function ArtisanAnalyticsPage() {
  const { token } = useAuth();

  const [orders, setOrders] = useState<ArtisanOrderSummary[]>([]);
  const [authoritativeTotal, setAuthoritativeTotal] = useState<number>(0);
  const [products, setProducts] = useState<ModeratedProduct[]>([]);
  const [isTruncated, setIsTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async (activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const [myProducts, firstPage] = await Promise.all([
        api.getMyProducts(activeToken),
        api.getArtisanOrders(activeToken, { page: 1, pageSize: 50, status: 'all' }),
      ]);

      const allOrders: ArtisanOrderSummary[] = [...firstPage.items];
      let hasMore = firstPage.hasNextPage;
      let currentPage = 1;

      while (hasMore && currentPage < MAX_ANALYTICS_PAGES) {
        currentPage += 1;
        const nextRes = await api.getArtisanOrders(activeToken, {
          page: currentPage,
          pageSize: 50,
          status: 'all',
        });
        allOrders.push(...nextRes.items);
        hasMore = nextRes.hasNextPage;
      }

      setProducts(myProducts);
      setOrders(allOrders);
      setAuthoritativeTotal(firstPage.total);
      setIsTruncated(hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workshop analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadAnalytics(token);
    });
    return () => {
      active = false;
    };
  }, [token, loadAnalytics]);

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="110px" />
        <Skeleton height="220px" />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorMessage
        title="Analytics Unavailable"
        message={error}
        onRetry={() => token && void loadAnalytics(token)}
      />
    );
  }

  const fetchedCount = orders.length;
  const confirmedOrders = orders.filter((o) => o.status === 'confirmed').length;
  const shippedOrders = orders.filter((o) => o.status === 'shipped').length;
  const deliveredOrders = orders.filter((o) => o.status === 'delivered').length;

  /**
   * Explicit Financial & Unit Eligibility Rules:
   * - Exclude cancelled and refunded orders.
   * - Paid online revenue includes only online orders with paymentStatus === 'paid'.
   * - Pending or failed online checkouts are excluded from all revenue and unit totals.
   * - COD orders are tracked separately as COD Order Value (never counted as paid online revenue).
   */
  const nonCancelledOrders = orders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'refunded',
  );

  const paidOnlineOrders = nonCancelledOrders.filter(
    (o) => o.paymentMethod !== 'cod' && o.paymentStatus === 'paid',
  );
  const activeCodOrders = nonCancelledOrders.filter((o) => o.paymentMethod === 'cod');
  const eligibleActiveOrders = nonCancelledOrders.filter(
    (o) =>
      (o.paymentMethod !== 'cod' && o.paymentStatus === 'paid') || o.paymentMethod === 'cod',
  );

  const paidOnlineRevenuePaise = paidOnlineOrders.reduce(
    (sum, o) => sum + o.artisanSubtotalInPaise,
    0,
  );

  const codOrderValuePaise = activeCodOrders.reduce(
    (sum, o) => sum + o.artisanSubtotalInPaise,
    0,
  );

  const grossOrderValuePaise = eligibleActiveOrders.reduce(
    (sum, o) => sum + o.artisanSubtotalInPaise,
    0,
  );

  // Aggregate units ordered per product from eligible artisan-owned line items only
  const orderedMap = new Map<
    string,
    { productId: string; title: string; unitsOrdered: number; grossPaise: number }
  >();
  for (const order of eligibleActiveOrders) {
    for (const item of order.lineItems) {
      const existing = orderedMap.get(item.productId);
      const lineTotal = item.snapshotPriceInPaise * item.quantity;
      if (existing) {
        existing.unitsOrdered += item.quantity;
        existing.grossPaise += lineTotal;
      } else {
        orderedMap.set(item.productId, {
          productId: item.productId,
          title: item.snapshotTitle,
          unitsOrdered: item.quantity,
          grossPaise: lineTotal,
        });
      }
    }
  }
  const topProducts = Array.from(orderedMap.values()).sort(
    (a, b) => b.unitsOrdered - a.unitsOrdered,
  );

  const lowStockProducts = products.filter(
    (p) => p.status !== 'archived' && p.stockCount <= LOW_STOCK_THRESHOLD,
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Workshop Performance</p>
        <h1 className={styles.title}>
          <BarChart3 size={24} aria-hidden={true} /> Studio Analytics
        </h1>
        <p className={styles.subtitle}>
          Order volume, artisan-attributable revenue, and inventory alerts derived directly from
          your verified orders and catalogue.
        </p>
      </header>

      <div className={styles.infoBox} role="note">
        <Info size={18} aria-hidden={true} />
        <span>
          <strong>Data Scope:</strong> Multi-artisan orders count only your workshop&apos;s{' '}
          <code>artisanSubtotalInPaise</code>. Pending or failed online checkouts, cancelled orders,
          and refunded orders are excluded from revenue and units ordered. Product views, traffic,
          and conversion rates are not tracked and are omitted.
          {isTruncated &&
            ` Showing analytics from the most recent ${fetchedCount} orders (out of ${authoritativeTotal} total).`}
        </span>
      </div>

      {/* Order & Revenue Metrics */}
      <section className={styles.kpiGrid} aria-label="Order and Revenue Metrics">
        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Total Orders</span>
          <p className={styles.kpiValue}>{authoritativeTotal}</p>
          <span className={styles.kpiSub}>
            {isTruncated
              ? `Fetched ${fetchedCount} most recent • `
              : ''}
            {confirmedOrders} confirmed &bull; {shippedOrders} shipped &bull; {deliveredOrders}{' '}
            delivered
          </span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Paid Online Revenue</span>
          <p className={styles.kpiValue}>{formatPaise(paidOnlineRevenuePaise)}</p>
          <span className={styles.kpiSub}>
            Settled online payments only (excl. COD, pending, failed, cancelled, refunded)
          </span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>COD Order Value</span>
          <p className={styles.kpiValue}>{formatPaise(codOrderValuePaise)}</p>
          <span className={styles.kpiSub}>
            Active cash-on-delivery orders (excl. cancelled/refunded)
          </span>
        </article>

        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Gross Active Order Value</span>
          <p className={styles.kpiValue}>
            <IndianRupee size={18} style={{ display: 'inline' }} aria-hidden={true} />
            {formatPaise(grossOrderValuePaise).replace(/^₹/, '')}
          </p>
          <span className={styles.kpiSub}>
            Paid online + active COD artisan line items
          </span>
        </article>
      </section>

      <div className={styles.splitGrid}>
        {/* Units Ordered by Product */}
        <section className={styles.panel} aria-label="Units Ordered by Product">
          <h2 className={styles.panelTitle}>
            <Package size={18} aria-hidden={true} /> Units Ordered by Product
          </h2>
          {topProducts.length === 0 ? (
            <p className={styles.emptyText}>No eligible product orders yet.</p>
          ) : (
            <ul className={styles.list}>
              {topProducts.map((row) => (
                <li key={row.productId} className={styles.listRow}>
                  <div>
                    <strong className={styles.rowTitle}>{row.title}</strong>
                    <span className={styles.rowSub}>
                      Eligible Value: {formatPaise(row.grossPaise)}
                    </span>
                  </div>
                  <Badge variant="gi">{row.unitsOrdered} ordered</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Low Stock Alerts */}
        <section className={styles.panel} aria-label="Low Stock Alerts">
          <h2 className={styles.panelTitle}>
            <AlertTriangle size={18} aria-hidden={true} /> Low-Stock Alerts (&le;{' '}
            {LOW_STOCK_THRESHOLD} left)
          </h2>
          {lowStockProducts.length === 0 ? (
            <p className={styles.emptyText}>All active products have healthy stock levels.</p>
          ) : (
            <ul className={styles.list}>
              {lowStockProducts.map((prod) => (
                <li key={prod.id} className={styles.listRow}>
                  <div>
                    <strong className={styles.rowTitle}>{prod.title}</strong>
                    <span className={styles.rowSub}>Status: {prod.status}</span>
                  </div>
                  <Badge variant={prod.stockCount === 0 ? 'status' : 'category'}>
                    {prod.stockCount === 0 ? 'Out of stock' : `${prod.stockCount} remaining`}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
