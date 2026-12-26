'use client';

import { useEffect, useState, useCallback } from 'react';
import { ShoppingBag, Truck, MapPin, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api, type StoreOrderSummary } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import styles from '../storeDashboard.module.css';

function canFulfillOrder(order: StoreOrderSummary): boolean {
  const hasConfirmedItem = order.lineItems.some((i) => i.fulfillmentStatus === 'confirmed');
  if (!hasConfirmedItem) return false;
  return order.paymentMethod === 'cod' || order.paymentStatus === 'paid';
}

export default function StoreOrdersPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;

  const [orders, setOrders] = useState<StoreOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadOrders = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getStoreOrders(storeId, activeToken);
      setOrders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOrders(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, loadOrders]);

  if (!activeStore) return null;

  const handleShip = async (orderId: string) => {
    if (!token || busyOrderId) return;
    setBusyOrderId(orderId);
    setFeedback(null);
    try {
      await api.fulfillStoreOrder(activeStore.storeId, orderId, token);
      setFeedback({ message: `Store items for order ${orderId} marked as shipped.` });
      await loadOrders(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to mark store items as shipped.',
        isError: true,
      });
    } finally {
      setBusyOrderId(null);
    }
  };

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
        title="Store Orders Unavailable"
        message={error}
        onRetry={() => token && void loadOrders(activeStore.storeId, token)}
      />
    );
  }

  const paidOnlineTotal = orders
    .filter(
      (o) =>
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'refunded' &&
        o.paymentMethod !== 'cod' &&
        o.paymentStatus === 'paid',
    )
    .reduce((sum, o) => sum + o.storeSubtotalInPaise, 0);

  const codOrderValue = orders
    .filter(
      (o) =>
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'refunded' &&
        o.paymentMethod === 'cod',
    )
    .reduce((sum, o) => sum + o.storeSubtotalInPaise, 0);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Store Fulfillment</p>
        <h1 className={styles.title}>
          <ShoppingBag size={24} aria-hidden={true} /> Store Orders &amp; Fulfillment
        </h1>
        <p className={styles.subtitle}>
          Displays only line items attributed to <strong>{activeStore.name}</strong>. COD order
          values are uncollected until courier settlement and are not counted as collected revenue.
        </p>
      </header>

      <section className={styles.kpiGrid} aria-label="Store Order Value Summary">
        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Paid Online Revenue</span>
          <p className={styles.kpiValue}>{formatPaise(paidOnlineTotal)}</p>
          <span className={styles.kpiSub}>Settled online payments only</span>
        </article>
        <article className={styles.kpiCard}>
          <span className={styles.kpiLabel}>COD Order Value (Uncollected)</span>
          <p className={styles.kpiValue}>{formatPaise(codOrderValue)}</p>
          <span className={styles.kpiSub}>Cash-on-delivery orders; not collected revenue</span>
        </article>
      </section>

      {feedback && (
        <div
          className={feedback.isError ? styles.feedbackError : styles.feedbackSuccess}
          role="status"
        >
          {feedback.message}
        </div>
      )}

      <section className={styles.panel} aria-label="Store Order List">
        <h2 className={styles.panelTitle}>Orders ({orders.length})</h2>
        {orders.length === 0 ? (
          <EmptyState
            title="No Store Orders"
            description="Orders containing this store's listings will appear here."
          />
        ) : (
          <ul className={styles.list}>
            {orders.map((order) => (
              <li key={order.id} className={styles.cardRow}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>
                    {order.id} &bull; {formatPaise(order.storeSubtotalInPaise)}
                  </span>
                  <span className={styles.rowMeta}>
                    {formatDate(order.createdAt)} &bull;{' '}
                    {order.paymentMethod === 'cod'
                      ? 'COD (Uncollected)'
                      : `Online (${order.paymentStatus})`}
                  </span>
                  <span className={styles.rowMeta}>
                    <MapPin size={12} style={{ display: 'inline' }} aria-hidden={true} />{' '}
                    {order.shippingDestination.recipientName} &mdash;{' '}
                    {order.shippingDestination.city}, {order.shippingDestination.state}{' '}
                    {order.shippingDestination.pincode}
                  </span>
                  {order.isMultiStoreOrder && (
                    <span className={styles.rowMeta}>
                      <AlertTriangle size={12} style={{ display: 'inline' }} aria-hidden={true} />{' '}
                      Multi-store order: only your store&apos;s items are shown.
                    </span>
                  )}
                  <span className={styles.rowMeta}>
                    Items:{' '}
                    {order.lineItems
                      .map(
                        (i) =>
                          `${i.snapshotTitle} x${i.quantity} (${i.fulfillmentStatus})`,
                      )
                      .join(', ')}
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <Badge variant="status">{order.orderStatus}</Badge>
                  {canFulfillOrder(order) && (
                    <Button
                      type="button"
                      size="sm"
                      leftIcon={<Truck size={14} aria-hidden={true} />}
                      isLoading={busyOrderId === order.id}
                      onClick={() => void handleShip(order.id)}
                    >
                      Mark Store Items Shipped
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
