'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Package, Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api, type StoreOwnedProduct, type StoreProductCategory } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
import styles from '../storeDashboard.module.css';

const CATEGORIES: readonly StoreProductCategory[] = [
  'textiles_handloom',
  'metal_glass',
  'woodwork',
  'pottery_ceramics',
  'natural_fibre',
  'stone_inlay',
  'leather_craft',
  'other',
];

export default function StoreProductsPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;
  const canEdit =
    activeStore?.memberRole === 'owner' || activeStore?.memberRole === 'manager';

  const [products, setProducts] = useState<StoreOwnedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<StoreProductCategory>('textiles_handloom');
  const [craftType, setCraftType] = useState('banarasi_silk');
  const [priceRupees, setPriceRupees] = useState('1500');
  const [stockCount, setStockCount] = useState('10');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadProducts = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const items = await api.getStoreProducts(storeId, activeToken);
      setProducts(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store products.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadProducts(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, loadProducts]);

  if (!activeStore) return null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !canEdit || submitting) return;
    setFeedback(null);

    const parsedRupees = Number(priceRupees);
    const parsedStock = Number(stockCount);
    if (title.trim().length < 3) {
      setFeedback({ message: 'Product title must be at least 3 characters.', isError: true });
      return;
    }
    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setFeedback({ message: 'Enter a valid positive price in rupees.', isError: true });
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setFeedback({ message: 'Stock count must be a non-negative integer.', isError: true });
      return;
    }

    setSubmitting(true);
    try {
      await api.createStoreProduct(
        activeStore.storeId,
        {
          title: title.trim(),
          description: description.trim(),
          category,
          craftType: craftType.trim(),
          priceInPaise: Math.round(parsedRupees * 100),
          stockCount: parsedStock,
        },
        token,
      );
      setTitle('');
      setDescription('');
      setFeedback({ message: 'Store-owned product created in draft status.' });
      await loadProducts(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to create store product.',
        isError: true,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (
    productId: string,
    nextStatus: 'draft' | 'out_of_stock' | 'archived',
  ) => {
    if (!token || !canEdit || busyId) return;
    setBusyId(productId);
    setFeedback(null);
    try {
      await api.updateStoreProduct(activeStore.storeId, productId, { status: nextStatus }, token);
      setFeedback({ message: `Product status updated to ${nextStatus}.` });
      await loadProducts(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to update product status.',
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
        title="Store Products Unavailable"
        message={error}
        onRetry={() => token && void loadProducts(activeStore.storeId, token)}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Store Catalogue</p>
        <h1 className={styles.title}>
          <Package size={24} aria-hidden={true} /> Store-Owned Products
        </h1>
        <p className={styles.subtitle}>
          Products created here have <code>ownerType = store</code> and are isolated to{' '}
          <strong>{activeStore.name}</strong>.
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
        <section className={styles.panel} aria-label="Create Store Product">
          <h2 className={styles.panelTitle}>Create Store-Owned Product</h2>
          <form onSubmit={(e) => void handleCreate(e)} className={styles.page}>
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label htmlFor="store-prod-title" className={styles.label}>
                  Title
                </label>
                <input
                  id="store-prod-title"
                  className={styles.input}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="store-prod-category" className={styles.label}>
                  Category
                </label>
                <select
                  id="store-prod-category"
                  className={styles.select}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as StoreProductCategory)}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="store-prod-craft" className={styles.label}>
                  Craft Type
                </label>
                <input
                  id="store-prod-craft"
                  className={styles.input}
                  value={craftType}
                  onChange={(e) => setCraftType(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="store-prod-price" className={styles.label}>
                  Price (INR)
                </label>
                <input
                  id="store-prod-price"
                  type="number"
                  min={1}
                  className={styles.input}
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="store-prod-stock" className={styles.label}>
                  Initial Stock
                </label>
                <input
                  id="store-prod-stock"
                  type="number"
                  min={0}
                  className={styles.input}
                  value={stockCount}
                  onChange={(e) => setStockCount(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className={styles.field}>
              <label htmlFor="store-prod-desc" className={styles.label}>
                Description
              </label>
              <textarea
                id="store-prod-desc"
                className={styles.textarea}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div>
              <Button
                type="submit"
                isLoading={submitting}
                leftIcon={<Plus size={16} aria-hidden={true} />}
              >
                Create Store Product
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className={styles.panel} aria-label="Store Product List">
        <h2 className={styles.panelTitle}>Catalogue ({products.length})</h2>
        {products.length === 0 ? (
          <EmptyState
            title="No Store-Owned Products"
            description="Create your first store-owned product above or manage authorized artisan listings."
          />
        ) : (
          <ul className={styles.list}>
            {products.map((prod) => (
              <li key={prod.id} className={styles.cardRow}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>{prod.title}</span>
                  <span className={styles.rowMeta}>
                    {prod.craftType} &bull; {formatPaise(prod.priceInPaise)} &bull; Stock:{' '}
                    {prod.stockCount}
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <Badge variant="status">{prod.status}</Badge>
                  {canEdit && prod.status !== 'archived' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      isLoading={busyId === prod.id}
                      onClick={() => void handleStatusChange(prod.id, 'archived')}
                    >
                      Archive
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
