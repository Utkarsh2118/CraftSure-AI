'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type ModeratedProduct,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

export default function AdminProductsPage() {
  const { profile, token } = useAuth();
  const [products, setProducts] = useState<ModeratedProduct[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('draft');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pendingDecision, setPendingDecision] = useState<{
    product: ModeratedProduct;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadProducts = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await api.getAdminProducts(token, statusFilter);
      setProducts(items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadProducts();
    });
    return () => {
      active = false;
    };
  }, [loadProducts]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const handleConfirmModeration = async () => {
    if (!token || !pendingDecision || submittingId) {
      return;
    }
    const { product, decision } = pendingDecision;
    const reason = reasons[product.id]?.trim();
    setSubmittingId(product.id);
    setFeedback(null);
    try {
      const result = await api.moderateAdminProduct(
        product.id,
        { decision, ...(reason ? { reason } : {}) },
        token,
      );
      setProducts((prev) =>
        prev.map((p) => (p.id === result.product.id ? result.product : p)),
      );
      setPendingDecision(null);
      setFeedback({
        type: 'success',
        message: `Product "${result.product.title}" marked as ${result.product.status}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to moderate product.',
      });
      setPendingDecision(null);
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Product Moderation</h1>
        <p className={styles.subtitle}>
          Review artisan and store catalogue submissions before publishing to buyers.
        </p>
      </header>

      <section className={styles.panel} aria-label="Product moderation filter">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="product-status-filter" className={styles.label}>
              Filter by status
            </label>
            <select
              id="product-status-filter"
              className={styles.select}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="draft">Draft (Pending Moderation)</option>
              <option value="active">Active</option>
              <option value="out_of_stock">Out of stock</option>
              <option value="archived">Archived / Rejected</option>
              <option value="all">All statuses</option>
            </select>
          </div>
        </div>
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
          Loading products for moderation...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadProducts()}>
            Retry
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className={styles.panel}>No products found for this moderation filter.</div>
      ) : (
        <section className={styles.panel} aria-label="Moderation queue">
          <h2 className={styles.panelTitle}>Products ({products.length})</h2>
          <div className={styles.list}>
            {products.map((product) => {
              const isConfirming = pendingDecision?.product.id === product.id;
              return (
                <article key={product.id} className={styles.cardRow}>
                  <div className={styles.rowMain}>
                    <h3 className={styles.rowTitle}>{product.title}</h3>
                    <p className={styles.rowMeta}>
                      Status: <strong>{product.status}</strong> · Price: ₹
                      {(product.priceInPaise / 100).toLocaleString('en-IN')} · Stock:{' '}
                      {product.stockCount}
                    </p>
                    {product.moderationNote && (
                      <p className={styles.rowMeta}>
                        Last moderation note: {product.moderationNote}
                      </p>
                    )}
                  </div>

                  <div className={styles.toolbar}>
                    <div className={styles.field}>
                      <label htmlFor={`mod-reason-${product.id}`} className={styles.label}>
                        Moderation reason
                      </label>
                      <input
                        id={`mod-reason-${product.id}`}
                        type="text"
                        className={styles.input}
                        value={reasons[product.id] ?? ''}
                        onChange={(e) =>
                          setReasons((prev) => ({
                            ...prev,
                            [product.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional approval/rejection note..."
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={submittingId !== null}
                      onClick={() =>
                        setPendingDecision({ product, decision: 'approve' })
                      }
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={submittingId !== null}
                      onClick={() =>
                        setPendingDecision({ product, decision: 'reject' })
                      }
                    >
                      Reject
                    </button>
                  </div>

                  {isConfirming && (
                    <div className={styles.confirmBox} role="region" aria-label="Confirm product moderation">
                      <p>
                        Confirm <strong>{pendingDecision.decision}</strong> for product{' '}
                        <strong>{product.title}</strong>?
                      </p>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={submittingId === product.id}
                          onClick={() => void handleConfirmModeration()}
                        >
                          {submittingId === product.id ? 'Submitting...' : 'Confirm Decision'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={submittingId === product.id}
                          onClick={() => setPendingDecision(null)}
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
