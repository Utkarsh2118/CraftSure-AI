'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Heart, ShoppingBag, ArrowRight, Trash2, Check } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { useCartStore } from '@/lib/store/cart';
import { useBuyerCartGuard } from '@/lib/auth/useBuyerCartGuard';
import { useAddToCartFeedback } from '@/lib/cart/useAddToCartFeedback';
import { PRODUCTS } from '@/lib/data/catalogue';
import { formatPaise } from '@/lib/utils/currency';
import { isOptimizedImageUrl } from '@/lib/utils/images';
import styles from './page.module.css';

export default function SavedItemsPage() {
  const wishlistIds = useCartStore((state) => state.wishlistIds);
  const toggleWishlist = useCartStore((state) => state.toggleWishlist);
  const { attemptAddToCart, cartNotice } = useBuyerCartGuard();
  const { executeAddWithFeedback, isProductAdded } = useAddToCartFeedback();

  const savedProducts = PRODUCTS.filter((p) => wishlistIds.includes(p.id));

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <h1 className={styles.title}>Your Saved Craft Items</h1>
            <p className={styles.subtitle}>
              Keep track of verified artisan creations from across Uttar Pradesh.
            </p>
          </header>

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
              }}
            >
              {cartNotice}
            </div>
          )}

          {savedProducts.length === 0 ? (
            <div className={styles.emptyBox}>
              <Heart size={48} style={{ color: 'var(--color-text-muted)', marginBottom: 'var(--space-4)' }} />
              <h2 className={styles.emptyTitle}>You haven&apos;t saved any items yet</h2>
              <p className={styles.emptyDesc}>
                Browse our regional handicraft catalogue and click the heart icon on any piece to save it for later.
              </p>
              <Link href="/browse" className={styles.browseLink}>
                Explore Regional Catalogue <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <div className={styles.grid}>
              {savedProducts.map((product) => {
                const isAdded = isProductAdded(product.id);
                return (
                <div
                  key={product.id}
                  className={styles.card}
                  data-product-card="true"
                  data-product-id={product.id}
                >
                  <div className={styles.imageWrapper}>
                    {product.images[0]?.url && (
                      <Image
                        src={product.images[0].url}
                        alt={product.images[0]?.altText ?? product.title}
                        fill
                        sizes="(max-width: 768px) 100vw, 33vw"
                        className={styles.image}
                        data-product-thumbnail="true"
                        unoptimized={!isOptimizedImageUrl(product.images[0].url)}
                      />
                    )}
                    <button
                      type="button"
                      className={styles.removeBtn}
                      onClick={() => toggleWishlist(product.id)}
                      aria-label={`Remove ${product.title} from saved items`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className={styles.cardContent}>
                    <span className={styles.artisan}>{product.artisanShopName}</span>
                    <Link href={`/products/${product.id}`} className={styles.productTitle}>
                      {product.title}
                    </Link>
                    <div className={styles.bottomRow}>
                      <span className={styles.price}>{formatPaise(product.priceInPaise)}</span>
                      <button
                        type="button"
                        className={`${styles.addToCartBtn} ${isAdded ? styles.addToCartBtnAdded : ''}`}
                        onClick={(e) =>
                          executeAddWithFeedback(
                            product.id,
                            () => attemptAddToCart(product, 1),
                            e.currentTarget,
                          )
                        }
                        aria-label={`Add ${product.title} to cart`}
                      >
                        {isAdded ? (
                          <>
                            <Check size={16} aria-hidden="true" />
                            Added!
                          </>
                        ) : (
                          <>
                            <ShoppingBag size={16} aria-hidden="true" />
                            Add to Cart
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
