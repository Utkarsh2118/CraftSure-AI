'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Layers, Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import {
  api,
  type StoreListingItem,
  type StoreAuthorizationSummary,
} from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import styles from '../storeDashboard.module.css';

export default function StoreListingsPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;
  const canEdit =
    activeStore?.memberRole === 'owner' || activeStore?.memberRole === 'manager';

  const [listings, setListings] = useState<StoreListingItem[]>([]);
  const [authorizations, setAuthorizations] = useState<StoreAuthorizationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [productId, setProductId] = useState('');
  const [authorizationId, setAuthorizationId] = useState('');
  const [priceRupees, setPriceRupees] = useState('2500');
  const [stockCount, setStockCount] = useState('5');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadData = useCallback(
    async (storeId: string, activeToken: string, loadAuths: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const [items, auths] = await Promise.all([
          api.getStoreListings(storeId, activeToken),
          loadAuths ? api.getStoreAuthorizations(storeId, activeToken) : Promise.resolve([]),
        ]);
        setListings(items);
        setAuthorizations(auths);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load store listings.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!token || !activeStore) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData(activeStore.storeId, token, canEdit);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, canEdit, loadData]);

  if (!activeStore) return null;

  const authById = new Map(authorizations.map((a) => [a.id, a]));

  const handleCreateListing = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !canEdit || submitting) return;
    setFeedback(null);

    const parsedRupees = Number(priceRupees);
    const parsedStock = Number(stockCount);
    if (!productId.trim()) {
      setFeedback({ message: 'Product UUID is required.', isError: true });
      return;
    }
    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setFeedback({ message: 'Enter a valid positive listing price in rupees.', isError: true });
      return;
    }

    setSubmitting(true);
    try {
      await api.createStoreListing(
        activeStore.storeId,
        {
          productId: productId.trim(),
          ...(authorizationId.trim() ? { authorizationId: authorizationId.trim() } : {}),
          storePriceInPaise: Math.round(parsedRupees * 100),
          stockCount: Number.isInteger(parsedStock) && parsedStock >= 0 ? parsedStock : 0,
          listingStatus: 'draft',
        },
        token,
      );
      setProductId('');
      setAuthorizationId('');
      setFeedback({ message: 'Store listing created.' });
      await loadData(activeStore.storeId, token, canEdit);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to create store listing.',
        isError: true,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (
    listing: StoreListingItem,
    nextStatus: 'active' | 'paused',
  ) => {
    if (!token || !canEdit || busyId) return;
    setBusyId(listing.id);
    setFeedback(null);
    try {
      await api.updateStoreListing(
        activeStore.storeId,
        listing.id,
        { listingStatus: nextStatus },
        token,
      );
      setFeedback({ message: `Listing status updated to ${nextStatus}.` });
      await loadData(activeStore.storeId, token, canEdit);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to update listing status.',
        isError: true,
      });
    } finally {
      setBusyId(null);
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
        title="Listings Unavailable"
        message={error}
        onRetry={() => token && void loadData(activeStore.storeId, token, canEdit)}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Hybrid Marketplace</p>
        <h1 className={styles.title}>
          <Layers size={24} aria-hidden={true} /> Store &amp; Artisan Listings
        </h1>
        <p className={styles.subtitle}>
          Artisan-owned products retain original artisan ownership and provenance; stores manage
          only store listing price, stock, and active state under valid artisan consent.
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

      {canEdit && (
        <section className={styles.panel} aria-label="Create Store Listing">
          <h2 className={styles.panelTitle}>Add Store Listing</h2>
          <form onSubmit={(e) => void handleCreateListing(e)} className={styles.page}>
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label htmlFor="listing-prod-id" className={styles.label}>
                  Product UUID
                </label>
                <input
                  id="listing-prod-id"
                  className={styles.input}
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  placeholder="UUID of store or authorized artisan product"
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="listing-auth-id" className={styles.label}>
                  Artisan Authorization UUID (required for artisan products)
                </label>
                <input
                  id="listing-auth-id"
                  className={styles.input}
                  value={authorizationId}
                  onChange={(e) => setAuthorizationId(e.target.value)}
                  placeholder="Leave blank for store-owned products"
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="listing-price" className={styles.label}>
                  Store Listing Price (INR)
                </label>
                <input
                  id="listing-price"
                  type="number"
                  min={1}
                  className={styles.input}
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="listing-stock" className={styles.label}>
                  Initial Stock
                </label>
                <input
                  id="listing-stock"
                  type="number"
                  min={0}
                  className={styles.input}
                  value={stockCount}
                  onChange={(e) => setStockCount(e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <Button
                type="submit"
                isLoading={submitting}
                leftIcon={<Plus size={16} aria-hidden={true} />}
              >
                Create Listing
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className={styles.panel} aria-label="Active & Draft Listings">
        <h2 className={styles.panelTitle}>Listings ({listings.length})</h2>
        {listings.length === 0 ? (
          <EmptyState
            title="No Store Listings"
            description="Add a listing for a store-owned product or an artisan-authorized product."
          />
        ) : (
          <ul className={styles.list}>
            {listings.map((item) => {
              const auth = item.authorizationId ? authById.get(item.authorizationId) : null;
              return (
                <li key={item.id} className={styles.cardRow}>
                  <div className={styles.rowMain}>
                    <span className={styles.rowTitle}>
                      {item.productTitle ?? item.productId}
                    </span>
                    <span className={styles.rowMeta}>
                      Owner: <strong>{item.productOwnerType ?? 'store'}</strong> &bull;{' '}
                      {formatPaise(item.storePriceInPaise)} &bull; Stock: {item.stockCount}
                      {auth ? ` • Consent: ${auth.status}` : ''}
                    </span>
                  </div>
                  <div className={styles.rowActions}>
                    <Badge variant="status">{item.listingStatus}</Badge>
                    {canEdit && item.listingStatus !== 'active' && (
                      <Button
                        type="button"
                        size="sm"
                        isLoading={busyId === item.id}
                        onClick={() => void handleToggleStatus(item, 'active')}
                      >
                        Activate
                      </Button>
                    )}
                    {canEdit && item.listingStatus === 'active' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        isLoading={busyId === item.id}
                        onClick={() => void handleToggleStatus(item, 'paused')}
                      >
                        Pause
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
