'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminOrderItem,
  type AdminOrderSummary,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

type AdminOrderTargetStatus = 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export default function AdminOrdersPage() {
  const { profile, token } = useAuth();
  const [orders, setOrders] = useState<AdminOrderItem[]>([]);
  const [summary, setSummary] = useState<AdminOrderSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [targetStatuses, setTargetStatuses] = useState<
    Record<string, AdminOrderTargetStatus>
  >({});
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    order: AdminOrderItem;
    status: AdminOrderTargetStatus;
  } | null>(null);
  const [confirmReconcile, setConfirmReconcile] = useState(false);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadOrders = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAdminOrders(token, statusFilter);
      setOrders(result.orders);
      setSummary(result.summary);
      setTargetStatuses((prev) => {
        const next: Record<string, AdminOrderTargetStatus> = { ...prev };
        for (const order of result.orders) {
          if (!next[order.id]) {
            const fallback: AdminOrderTargetStatus =
              order.status === 'shipped' ||
              order.status === 'delivered' ||
              order.status === 'cancelled'
                ? order.status
                : 'confirmed';
            next[order.id] = fallback;
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOrders();
    });
    return () => {
      active = false;
    };
  }, [loadOrders]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const handleConfirmStatusUpdate = async () => {
    if (!token || !pendingStatusChange || submittingKey) {
      return;
    }
    const { order, status } = pendingStatusChange;
    setSubmittingKey(`order:${order.id}`);
    setFeedback(null);
    try {
      await api.updateAdminOrderStatus(order.id, { status }, token);
      setPendingStatusChange(null);
      await loadOrders();
      setFeedback({
        type: 'success',
        message: `Order ${order.id} updated to ${status}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to update order status.',
      });
      setPendingStatusChange(null);
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleConfirmReconcile = async () => {
    if (!token || submittingKey) {
      return;
    }
    setSubmittingKey('reconcile');
    setFeedback(null);
    try {
      const result = await api.reconcileExpiredAdminOrders(token, 30);
      setConfirmReconcile(false);
      await loadOrders();
      setFeedback({
        type: 'success',
        message: `Reconciled expired orders (${result.releasedOrderIds.length} released).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to reconcile expired orders.',
      });
      setConfirmReconcile(false);
    } finally {
      setSubmittingKey(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Platform Orders &amp; Escalations</h1>
        <p className={styles.subtitle}>
          Monitor marketplace order fulfilment, handle escalations, and reconcile expired
          payment holds.
        </p>
      </header>

      {summary && (
        <section className={styles.kpiGrid} aria-label="Order summary metrics">
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Total Orders</span>
            <span className={styles.kpiValue}>{summary.totalOrders}</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Confirmed</span>
            <span className={styles.kpiValue}>{summary.confirmedOrders}</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Shipped</span>
            <span className={styles.kpiValue}>{summary.shippedOrders}</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Paid Revenue</span>
            <span className={styles.kpiValue}>
              ₹{(summary.paidRevenuePaise / 100).toLocaleString('en-IN')}
            </span>
          </div>
        </section>
      )}

      <section className={styles.panel} aria-label="Order controls">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="order-status-filter" className={styles.label}>
              Filter by status
            </label>
            <select
              id="order-status-filter"
              className={styles.select}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={submittingKey !== null}
            onClick={() => setConfirmReconcile(true)}
          >
            Reconcile Expired Orders
          </button>
        </div>

        {confirmReconcile && (
          <div className={styles.confirmBox} role="region" aria-label="Confirm order reconciliation">
            <p>Confirm reconciling expired unpaid orders (30-minute hold TTL)?</p>
            <div className={styles.rowActions}>
              <button
                type="button"
                className="btn-primary"
                disabled={submittingKey === 'reconcile'}
                onClick={() => void handleConfirmReconcile()}
              >
                {submittingKey === 'reconcile' ? 'Reconciling...' : 'Confirm Reconcile'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={submittingKey === 'reconcile'}
                onClick={() => setConfirmReconcile(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {feedback && (
        <div
          role="status"
          className={feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError}
        >
          {feedback.message}
        </div>
      )}

      {loading ? (
        <div className={styles.panel} role="status" aria-live="polite">
          Loading platform orders...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadOrders()}>
            Retry
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className={styles.panel}>No orders match the current filter.</div>
      ) : (
        <section className={styles.panel} aria-label="Platform orders list">
          <h2 className={styles.panelTitle}>Orders ({orders.length})</h2>
          <div className={styles.list}>
            {orders.map((order) => {
              const chosenStatus = targetStatuses[order.id] ?? 'confirmed';
              const isConfirming = pendingStatusChange?.order.id === order.id;
              return (
                <article key={order.id} className={styles.cardRow}>
                  <div className={styles.rowHeader}>
                    <div className={styles.rowMain}>
                      <h3 className={styles.rowTitle}>Order {order.id}</h3>
                      <p className={styles.rowMeta}>
                        Status: <strong>{order.status}</strong> · Payment:{' '}
                        {order.paymentMethod} ({order.paymentStatus}) · Total: ₹
                        {(order.totalInPaise / 100).toLocaleString('en-IN')}
                      </p>
                      <p className={styles.rowMeta}>
                        Destination: {order.shippingCity}, {order.shippingState} (
                        {order.shippingPincode}) · Items: {order.lineItems.length}
                      </p>
                    </div>
                    <div className={styles.rowActions}>
                      <label htmlFor={`order-status-${order.id}`} className={styles.label}>
                        Update status
                      </label>
                      <select
                        id={`order-status-${order.id}`}
                        className={styles.select}
                        value={chosenStatus}
                        onChange={(e) =>
                          setTargetStatuses((prev) => ({
                            ...prev,
                            [order.id]: e.target.value as AdminOrderTargetStatus,
                          }))
                        }
                      >
                        <option value="confirmed">confirmed</option>
                        <option value="shipped">shipped</option>
                        <option value="delivered">delivered</option>
                        <option value="cancelled">cancelled</option>
                      </select>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={submittingKey !== null}
                        onClick={() =>
                          setPendingStatusChange({ order, status: chosenStatus })
                        }
                      >
                        Update Order
                      </button>
                    </div>
                  </div>

                  {isConfirming && (
                    <div className={styles.confirmBox} role="region" aria-label="Confirm order status update">
                      <p>
                        Confirm updating order <strong>{order.id}</strong> to{' '}
                        <strong>{pendingStatusChange.status}</strong>?
                      </p>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={submittingKey === `order:${order.id}`}
                          onClick={() => void handleConfirmStatusUpdate()}
                        >
                          {submittingKey === `order:${order.id}`
                            ? 'Updating...'
                            : 'Confirm Order Update'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={submittingKey === `order:${order.id}`}
                          onClick={() => setPendingStatusChange(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
