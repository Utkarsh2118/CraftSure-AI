'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Boxes } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api, type StoreListingItem } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import styles from '../storeDashboard.module.css';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `inv-${crypto.randomUUID()}`;
  }
  return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function StoreInventoryPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;

  const [listings, setListings] = useState<StoreListingItem[]>([]);
  const [selectedListingId, setSelectedListingId] = useState('');
  const [deltaInput, setDeltaInput] = useState('5');
  const [reason, setReason] = useState<'restock' | 'manual_adjustment' | 'initial_stock'>('restock');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadListings = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const items = await api.getStoreListings(storeId, activeToken);
      setListings(items);
      setSelectedListingId((prev) =>
        prev && items.some((l) => l.id === prev) ? prev : (items[0]?.id ?? ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadListings(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, loadListings]);

  if (!activeStore) return null;

  const selectedListing = listings.find((l) => l.id === selectedListingId) ?? null;

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !selectedListing || submitting) return;
    setFeedback(null);

    const delta = Number(deltaInput);
    if (!Number.isInteger(delta) || delta === 0) {
      setFeedback({ message: 'Delta must be a non-zero integer.', isError: true });
      return;
    }
    if (selectedListing.stockCount + delta < 0) {
      setFeedback({
        message: 'Adjustment rejected: resulting stock cannot become negative.',
        isError: true,
      });
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = createIdempotencyKey();
      const res = await api.adjustStoreInventory(
        activeStore.storeId,
        selectedListing.id,
        { delta, reason, idempotencyKey },
        token,
      );
      setFeedback({
        message: `Inventory updated: ${res.ledger.previousStock} -> ${res.ledger.newStock} units (key: ${res.ledger.idempotencyKey ?? idempotencyKey}).`,
      });
      await loadListings(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to adjust inventory.',
        isError: true,
      });
    } finally {
      setSubmitting(false);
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
        title="Inventory Unavailable"
        message={error}
        onRetry={() => token && void loadListings(activeStore.storeId, token)}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Stock Ledger</p>
        <h1 className={styles.title}>
          <Boxes size={24} aria-hidden={true} /> Store Inventory
        </h1>
        <p className={styles.subtitle}>
          Every stock change uses an idempotency key and records an immutable ledger entry.
        </p>
      </header>

      {feedback && (
        <div
          className={feedback.isError ? styles.feedbackError : styles.feedbackSuccess}
          role="status"
        >
          {feedback.message}
        </div>
      )}

      {listings.length === 0 ? (
        <EmptyState
          title="No Store Listings for Inventory"
          description="Create a store listing first before adjusting stock."
        />
      ) : (
        <>
          <section className={styles.panel} aria-label="Adjust Stock">
            <h2 className={styles.panelTitle}>Adjust Listing Stock</h2>
            <form onSubmit={(e) => void handleAdjust(e)} className={styles.page}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label htmlFor="inv-listing" className={styles.label}>
                    Listing
                  </label>
                  <select
                    id="inv-listing"
                    className={styles.select}
                    value={selectedListingId}
                    onChange={(e) => setSelectedListingId(e.target.value)}
                  >
                    {listings.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.productTitle ?? l.productId} (Current: {l.stockCount})
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.field}>
                  <label htmlFor="inv-delta" className={styles.label}>
                    Quantity Delta (+/-)
                  </label>
                  <input
                    id="inv-delta"
                    type="number"
                    className={styles.input}
                    value={deltaInput}
                    onChange={(e) => setDeltaInput(e.target.value)}
                    required
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="inv-reason" className={styles.label}>
                    Reason
                  </label>
                  <select
                    id="inv-reason"
                    className={styles.select}
                    value={reason}
                    onChange={(e) =>
                      setReason(e.target.value as 'restock' | 'manual_adjustment' | 'initial_stock')
                    }
                  >
                    <option value="restock">Restock</option>
                    <option value="manual_adjustment">Manual Adjustment</option>
                    <option value="initial_stock">Initial Stock</option>
                  </select>
                </div>
              </div>
              <div>
                <Button type="submit" isLoading={submitting}>
                  Apply Stock Adjustment
                </Button>
              </div>
            </form>
          </section>

          <section className={styles.panel} aria-label="Current Stock Levels">
            <h2 className={styles.panelTitle}>Current Stock Levels</h2>
            <ul className={styles.list}>
              {listings.map((item) => (
                <li key={item.id} className={styles.cardRow}>
                  <div className={styles.rowMain}>
                    <span className={styles.rowTitle}>
                      {item.productTitle ?? item.productId}
                    </span>
                    <span className={styles.rowMeta}>Listing ID: {item.id}</span>
                  </div>
                  <div className={styles.rowActions}>
                    <Badge variant={item.stockCount === 0 ? 'status' : 'gi'}>
                      {item.stockCount} units
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
