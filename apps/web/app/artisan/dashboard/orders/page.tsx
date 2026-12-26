'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  ShoppingBag,
  Truck,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  MapPin,
} from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  api,
  ApiClientError,
  type ArtisanOrderSummary,
} from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import styles from './page.module.css';

const PAGE_SIZE = 10;

type OrderStatusFilter = 'all' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

function isOrderShippable(order: ArtisanOrderSummary): boolean {
  if (order.status !== 'confirmed') return false;
  if (order.isMultiArtisanOrder) return false;
  return order.paymentMethod === 'cod' || order.paymentStatus === 'paid';
}

export default function ArtisanOrdersPage() {
  const { token } = useAuth();

  const [orders, setOrders] = useState<ArtisanOrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    message: string;
    isError?: boolean;
  } | null>(null);

  const loadOrders = useCallback(
    async (activeToken: string, targetPage: number, targetStatus: OrderStatusFilter) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getArtisanOrders(activeToken, {
          page: targetPage,
          pageSize: PAGE_SIZE,
          status: targetStatus,
        });
        setOrders(res.items);
        setTotal(res.total);
        setHasNextPage(res.hasNextPage);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load your workshop orders.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOrders(token, page, statusFilter);
    });
    return () => {
      active = false;
    };
  }, [token, page, statusFilter, loadOrders]);

  const toggleExpanded = (orderId: string) => {
    setExpandedIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleMarkShipped = async (order: ArtisanOrderSummary) => {
    if (!token || !isOrderShippable(order)) return;
    setBusyOrderId(order.id);
    setActionFeedback(null);

    try {
      await api.updateArtisanOrderStatus(order.id, { status: 'shipped' }, token);
      setActionFeedback({
        message: `Order ${order.id} marked as shipped.`,
      });
      await loadOrders(token, page, statusFilter);
    } catch (err) {
      let message = err instanceof Error ? err.message : 'Failed to update order status.';
      if (err instanceof ApiClientError) {
        if (err.code === 'MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT') {
          message =
            'This order contains items from multiple artisans and cannot be marked shipped at the whole-order level.';
        } else if (err.code === 'PAYMENT_REQUIRED') {
          message = 'Online orders cannot be marked shipped before payment is confirmed.';
        }
      }
      setActionFeedback({ message, isError: true });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Workshop Fulfilment</p>
          <h1 className={styles.title}>
            <ShoppingBag size={24} aria-hidden={true} /> Orders &amp; Dispatch
          </h1>
          <p className={styles.subtitle}>
            View orders containing your craft pieces and mark eligible single-artisan orders as
            shipped.
          </p>
        </div>

        <div className={styles.filterGroup}>
          <label htmlFor="artisan-order-status-filter" className={styles.label}>
            Order Status
          </label>
          <select
            id="artisan-order-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as OrderStatusFilter);
            }}
            className={styles.select}
          >
            <option value="all">All Orders</option>
            <option value="confirmed">Confirmed</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </header>

      {actionFeedback && (
        <div
          role={actionFeedback.isError ? 'alert' : 'status'}
          className={actionFeedback.isError ? styles.errorBanner : styles.successBanner}
        >
          {actionFeedback.message}
        </div>
      )}

      {loading ? (
        <div className={styles.list}>
          <Skeleton height="128px" />
          <Skeleton height="128px" />
        </div>
      ) : error ? (
        <ErrorMessage
          title="Could not load artisan orders"
          message={error}
          onRetry={() => token && void loadOrders(token, page, statusFilter)}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No matching orders"
          description="Orders containing your approved craft items will appear here once placed by buyers."
        />
      ) : (
        <>
          <div className={styles.list}>
            {orders.map((order) => {
              const expanded = Boolean(expandedIds[order.id]);
              const shippable = isOrderShippable(order);
              const totalUnits = order.lineItems.reduce((sum, li) => sum + li.quantity, 0);

              return (
                <article key={order.id} className={styles.orderCard}>
                  <div className={styles.orderTop}>
                    <div className={styles.orderSummary}>
                      <div className={styles.orderIdRow}>
                        <h2 className={styles.orderId}>{order.id}</h2>
                        <Badge variant="status">{order.status}</Badge>
                        <Badge variant="category">
                          {order.paymentMethod.toUpperCase()} &bull; {order.paymentStatus}
                        </Badge>
                      </div>
                      <p className={styles.orderMeta}>
                        {formatDate(order.createdAt)} &bull; {totalUnits} item(s) &bull; Artisan
                        Subtotal: <strong>{formatPaise(order.artisanSubtotalInPaise)}</strong>
                      </p>
                      <p className={styles.destinationLine}>
                        <MapPin size={14} aria-hidden={true} />
                        <span>
                          Deliver to {order.shippingDestination.recipientName} &mdash;{' '}
                          {order.shippingDestination.city}, {order.shippingDestination.state}{' '}
                          {order.shippingDestination.pincode}
                        </span>
                      </p>
                    </div>

                    <div className={styles.orderActions}>
                      {order.status === 'confirmed' && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={!shippable || busyOrderId === order.id}
                          isLoading={busyOrderId === order.id}
                          leftIcon={<Truck size={15} aria-hidden={true} />}
                          onClick={() => void handleMarkShipped(order)}
                        >
                          Mark as Shipped
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-expanded={expanded}
                        onClick={() => toggleExpanded(order.id)}
                        rightIcon={
                          expanded ? (
                            <ChevronUp size={15} aria-hidden={true} />
                          ) : (
                            <ChevronDown size={15} aria-hidden={true} />
                          )
                        }
                      >
                        {expanded ? 'Hide Items' : 'View Items'}
                      </Button>
                    </div>
                  </div>

                  {order.isMultiArtisanOrder && (
                    <div className={styles.multiArtisanNotice} role="note">
                      <AlertTriangle size={16} aria-hidden={true} />
                      <span>
                        Multi-artisan order: only your workshop&apos;s items are shown. Whole-order
                        shipping is disabled so other workshops&apos; fulfilment states are not
                        overwritten.
                      </span>
                    </div>
                  )}

                  {!order.isMultiArtisanOrder &&
                    order.status === 'confirmed' &&
                    order.paymentMethod !== 'cod' &&
                    order.paymentStatus !== 'paid' && (
                      <div className={styles.multiArtisanNotice} role="note">
                        <AlertTriangle size={16} aria-hidden={true} />
                        <span>
                          Awaiting online payment confirmation before this order can be shipped.
                        </span>
                      </div>
                    )}

                  {expanded && (
                    <div className={styles.itemsPanel}>
                      <h3 className={styles.itemsHeading}>Your Line Items</h3>
                      <ul className={styles.itemsList}>
                        {order.lineItems.map((item) => (
                          <li key={`${order.id}-${item.productId}`} className={styles.lineItem}>
                            <div>
                              <span className={styles.itemTitle}>{item.snapshotTitle}</span>
                              <span className={styles.itemQty}>
                                Qty: {item.quantity} &times; {formatPaise(item.snapshotPriceInPaise)}
                              </span>
                            </div>
                            <span className={styles.itemTotal}>
                              {formatPaise(item.snapshotPriceInPaise * item.quantity)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <nav className={styles.pagination} aria-label="Orders pagination">
            <span className={styles.pageInfo}>
              Page {page} &bull; {total} total order(s)
            </span>
            <div className={styles.pageButtons}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!hasNextPage || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
