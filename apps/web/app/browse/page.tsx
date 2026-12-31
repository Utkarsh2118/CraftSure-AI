'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ShoppingBag, ShieldCheck, Check, Search } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api } from '@/lib/api/client';
import { withColdStartRetry } from '@/lib/api/coldStart';
import { formatPaise } from '@/lib/utils/currency';
import { isOptimizedImageUrl } from '@/lib/utils/images';
import { useBuyerCartGuard } from '@/lib/auth/useBuyerCartGuard';
import { useAddToCartFeedback } from '@/lib/cart/useAddToCartFeedback';
import type { CraftCategory, District, Product } from '@craftsure/shared-types';
import styles from './page.module.css';

const CATEGORY_OPTIONS: { label: string; value: CraftCategory | 'all' }[] = [
  { label: 'All Categories', value: 'all' },
  { label: 'Textiles & Handloom', value: 'textiles_handloom' },
  { label: 'Metal & Glass', value: 'metal_glass' },
  { label: 'Woodwork', value: 'woodwork' },
  { label: 'Pottery & Ceramics', value: 'pottery_ceramics' },
  { label: 'Stone Inlay', value: 'stone_inlay' },
  { label: 'Natural Fibre', value: 'natural_fibre' },
];

const BROWSE_PAGE_SIZE = 24;

function BrowseContent() {
  const searchParams = useSearchParams();
  const initialDistrict = searchParams.get('district') ?? 'all';
  const initialCraft = searchParams.get('craft') ?? '';
  const initialCategory = (searchParams.get('category') as CraftCategory) ?? 'all';
  const initialQuery = searchParams.get('q') ?? '';
  const initialGiOnly = searchParams.get('giCertifiedOnly') === 'true';
  const initialSort = searchParams.get('sort') ?? 'latest';
  const parsedPage = Number.parseInt(searchParams.get('page') ?? '1', 10);
  const initialPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const [selectedDistrict, setSelectedDistrict] = useState(initialDistrict);
  const [selectedCategory, setSelectedCategory] = useState<CraftCategory | 'all'>(initialCategory);
  const [giOnly, setGiOnly] = useState(initialGiOnly);
  const [sortOption, setSortOption] = useState(initialSort);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(initialQuery);
  const [page, setPage] = useState(initialPage);
  const [totalProducts, setTotalProducts] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);

  const [districts, setDistricts] = useState<District[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSlowLoading, setIsSlowLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery((prev) => {
        if (prev !== searchQuery) {
          setPage(1);
        }
        return searchQuery;
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (selectedDistrict !== 'all') params.set('district', selectedDistrict);
    if (selectedCategory !== 'all') params.set('category', selectedCategory);
    if (initialCraft) params.set('craft', initialCraft);
    if (debouncedSearchQuery.trim()) params.set('q', debouncedSearchQuery.trim());
    if (giOnly) params.set('giCertifiedOnly', 'true');
    if (sortOption !== 'latest') params.set('sort', sortOption);
    if (page > 1) params.set('page', String(page));
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, [selectedDistrict, selectedCategory, initialCraft, debouncedSearchQuery, giOnly, sortOption, page]);

  const { attemptAddToCart, cartNotice, clearCartNotice } = useBuyerCartGuard();
  const { executeAddWithFeedback, isProductAdded } = useAddToCartFeedback();

  const loadDistricts = useCallback(async () => {
    try {
      const data = await api.getDistricts();
      setDistricts(data);
    } catch {
      // Non-blocking: district dropdown gracefully stays empty if districts endpoint fails
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getDistricts()
      .then((data) => {
        if (active) setDistricts(data);
      })
      .catch(() => {
        // Non-blocking: district dropdown gracefully stays empty if districts endpoint fails
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProducts = useCallback(async () => {
    setIsLoading(true);
    setIsSlowLoading(false);
    setErrorMessage(null);
    if (districts.length === 0) {
      void loadDistricts();
    }
    try {
      const res = await withColdStartRetry(
        () =>
          api.getProductsPage({
            district: selectedDistrict === 'all' ? undefined : selectedDistrict,
            category: selectedCategory === 'all' ? undefined : selectedCategory,
            craft: initialCraft || undefined,
            ...(debouncedSearchQuery.trim() ? { q: debouncedSearchQuery.trim() } : {}),
            giCertifiedOnly: giOnly || undefined,
            sort: sortOption as 'latest' | 'price_asc' | 'price_desc',
            page,
            pageSize: BROWSE_PAGE_SIZE,
          }),
        { onSlow: () => setIsSlowLoading(true) },
      );
      setProducts(res.items);
      setTotalProducts(res.total);
      setHasNextPage(res.hasNextPage);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load products from the catalogue.',
      );
    } finally {
      setIsSlowLoading(false);
      setIsLoading(false);
    }
  }, [selectedDistrict, selectedCategory, initialCraft, debouncedSearchQuery, giOnly, sortOption, page, districts.length, loadDistricts]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await withColdStartRetry(
          () =>
            api.getProductsPage({
              district: selectedDistrict === 'all' ? undefined : selectedDistrict,
              category: selectedCategory === 'all' ? undefined : selectedCategory,
              craft: initialCraft || undefined,
              ...(debouncedSearchQuery.trim() ? { q: debouncedSearchQuery.trim() } : {}),
              giCertifiedOnly: giOnly || undefined,
              sort: sortOption as 'latest' | 'price_asc' | 'price_desc',
              page,
              pageSize: BROWSE_PAGE_SIZE,
            }),
          { onSlow: () => { if (active) setIsSlowLoading(true); } },
        );
        if (!active) return;
        setProducts(res.items);
        setTotalProducts(res.total);
        setHasNextPage(res.hasNextPage);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load products from the catalogue.',
        );
      } finally {
        if (active) {
          setIsSlowLoading(false);
          setIsLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedDistrict, selectedCategory, initialCraft, debouncedSearchQuery, giOnly, sortOption, page]);

  const handleAddToCart = (product: Product, buttonElement: HTMLElement | null) => {
    executeAddWithFeedback(product.id, () => attemptAddToCart(product, 1), buttonElement);
  };

  const resetFilters = () => {
    setSelectedDistrict('all');
    setSelectedCategory('all');
    setGiOnly(false);
    setSearchQuery('');
    setDebouncedSearchQuery('');
    setSortOption('latest');
    setPage(1);
  };

  return (
    <div className="container">
      <header className={styles.header}>
        <h1 className={styles.title}>Uttar Pradesh Handicrafts Marketplace</h1>
        <p className={styles.subtitle}>
          Directly sourced from verified master craftspeople, weaving societies, and artisan guilds.
        </p>
      </header>

      <div className={styles.layout}>
        {/* Sidebar Filters */}
        <aside className={styles.sidebar} aria-label="Filters">
          <div className={styles.filterHeading}>
            <span>Filter Catalogue</span>
            {(selectedDistrict !== 'all' || selectedCategory !== 'all' || giOnly || searchQuery) && (
              <button
                type="button"
                className={styles.clearButton}
                onClick={resetFilters}
              >
                Reset All
              </button>
            )}
          </div>

          <div className={styles.filterGroup}>
            <label htmlFor="product-search" className={styles.filterLabel}>
              Search Products
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search
                size={15}
                aria-hidden="true"
                style={{ position: 'absolute', left: 10, color: 'var(--color-text-muted)' }}
              />
              <input
                id="product-search"
                type="search"
                placeholder="Search crafts, materials..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={styles.select}
                style={{ paddingLeft: 32 }}
              />
            </div>
          </div>

          <div className={styles.filterGroup}>
            <label htmlFor="district-select" className={styles.filterLabel}>
              Origin District
            </label>
            <select
              id="district-select"
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className={styles.select}
            >
              <option value="all">All UP Districts ({districts.length || 20})</option>
              {districts.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name} ({d.division.replace(' Division', '')})
                </option>
              ))}
            </select>
          </div>

          <div className={styles.filterGroup}>
            <label htmlFor="category-select" className={styles.filterLabel}>
              Craft Domain
            </label>
            <select
              id="category-select"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as CraftCategory | 'all')}
              className={styles.select}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.filterGroup}>
            <span className={styles.filterLabel}>Statutory Protection</span>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={giOnly}
                onChange={(e) => setGiOnly(e.target.checked)}
              />
              <ShieldCheck size={16} aria-hidden="true" />
              Verified GI Items Only
            </label>
          </div>
        </aside>

        {/* Product Grid Area */}
        <main>
          <div className={styles.topBar}>
            <span className={styles.resultCount}>
              {isLoading ? (
                'Loading handcrafted items...'
              ) : (
                <>
                  Showing <strong>{products.length}</strong> authentic handcrafted items
                </>
              )}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <label
                htmlFor="sort-select"
                style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}
              >
                Sort by:
              </label>
              <select
                id="sort-select"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value)}
                className={styles.sortSelect}
              >
                <option value="latest">Latest Arrivals</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {cartNotice && (
            <div
              role="alert"
              style={{
                padding: '0.85rem 1rem',
                marginBottom: '1rem',
                borderRadius: 10,
                border: '1px solid #fecaca',
                background: '#fef2f2',
                color: '#991b1b',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <span>{cartNotice}</span>
              <button
                type="button"
                className={styles.clearButton}
                onClick={clearCartNotice}
                aria-label="Dismiss notice"
              >
                Dismiss
              </button>
            </div>
          )}

          {errorMessage ? (
            <div role="alert" style={{ padding: '2rem', textAlign: 'center', border: '1px solid #fecaca', borderRadius: 12 }}>
              <p style={{ color: '#b91c1c', marginBottom: '1rem' }}>{errorMessage}</p>
              <button type="button" className={styles.clearButton} onClick={() => void loadProducts()}>
                Retry
              </button>
            </div>
          ) : isLoading ? (
            <div style={{ padding: '3rem 0', textAlign: 'center', color: 'var(--color-text-secondary)' }} role="status">
              <p style={{ margin: 0 }}>Loading live catalogue from CraftSure AI...</p>
              {isSlowLoading && (
                <p style={{ marginTop: '0.5rem', fontSize: '0.9rem' }}>
                  Waking up marketplace service… This may take a few seconds on first load.
                </p>
              )}
            </div>
          ) : products.length === 0 ? (
            <div style={{ padding: '3rem 1rem', textAlign: 'center' }}>
              <p style={{ color: 'var(--color-text-secondary)', marginBottom: '1rem' }}>
                No handcrafted products match your current filters.
              </p>
              <button type="button" className={styles.clearButton} onClick={resetFilters}>
                Reset Filters
              </button>
            </div>
          ) : (
            <div className={styles.grid}>
              {products.map((product) => {
                const isAdded = isProductAdded(product.id);
                return (
                <article
                  key={product.id}
                  className={styles.card}
                  data-product-card="true"
                  data-product-id={product.id}
                >
                  <div className={styles.imageWrapper}>
                    {product.images[0]?.url ? (
                      <Image
                        src={product.images[0].url}
                        alt={product.images[0].altText}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        className={styles.cardImage}
                        data-product-thumbnail="true"
                        unoptimized={!isOptimizedImageUrl(product.images[0].url)}
                      />
                    ) : null}
                    <div className={styles.badgeOverlay}>
                      {product.originDistrict && (
                        <Badge variant="district">{product.originDistrict}</Badge>
                      )}
                      {product.isGiCraftItem && <Badge variant="gi">GI Verified</Badge>}
                    </div>
                  </div>

                  <div className={styles.cardContent}>
                    <span className={styles.artisanName}>{product.artisanShopName}</span>
                    <h2 className={styles.cardTitle}>
                      <Link href={`/products/${product.id}`}>{product.title}</Link>
                    </h2>
                    <p className={styles.cardDesc}>{product.description}</p>

                    <div className={styles.priceRow}>
                      <span className={styles.price}>{formatPaise(product.priceInPaise)}</span>
                      <button
                        type="button"
                        className={`${styles.addToCartBtn} ${isAdded ? styles.addToCartBtnAdded : ''}`}
                        onClick={(e) => handleAddToCart(product, e.currentTarget)}
                        aria-label={`Add ${product.title} to cart`}
                      >
                        {isAdded ? (
                          <>
                            <Check size={14} aria-hidden="true" /> Added!
                          </>
                        ) : (
                          <>
                            <ShoppingBag size={14} aria-hidden="true" /> Add to Cart
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
                );
              })}
            </div>
          )}

          {!isLoading && !errorMessage && (hasNextPage || page > 1) && (
            <nav
              aria-label="Catalogue pagination"
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '1rem',
                marginTop: '2rem',
              }}
            >
              <button
                type="button"
                className={styles.clearButton}
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <span style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                Page {page}
                {totalProducts > BROWSE_PAGE_SIZE
                  ? ` of ${Math.ceil(totalProducts / BROWSE_PAGE_SIZE)}`
                  : ''}
              </span>
              <button
                type="button"
                className={styles.clearButton}
                disabled={!hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </main>
      </div>
    </div>
  );
}

export default function BrowsePage() {
  return (
    <>
      <Header />
      <div className={styles.main} id="main-content">
        <Suspense
          fallback={
            <div className="container" style={{ padding: '2rem 0' }}>
              Loading catalogue...
            </div>
          }
        >
          <BrowseContent />
        </Suspense>
      </div>
    </>
  );
}
