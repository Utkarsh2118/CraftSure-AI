'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ShieldCheck, MapPin, Award } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api, type ProductProvenanceData } from '@/lib/api/client';
import { withColdStartRetry } from '@/lib/api/coldStart';
import { formatPaise } from '@/lib/utils/currency';
import { isOptimizedImageUrl } from '@/lib/utils/images';
import type { Product } from '@craftsure/shared-types';
import { ProductActions } from './ProductActions';
import styles from './page.module.css';

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const productId = typeof params?.id === 'string' ? params.id : '';

  const [product, setProduct] = useState<Product | null>(null);
  const [provenance, setProvenance] = useState<ProductProvenanceData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSlowLoading, setIsSlowLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProduct = useCallback(async () => {
    if (!productId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setIsSlowLoading(false);
    setErrorMessage(null);
    try {
      const [fetched, provData] = await withColdStartRetry(
        () =>
          Promise.all([
            api.getProduct(productId),
            api.getProductProvenance(productId).catch(() => null),
          ]),
        { onSlow: () => setIsSlowLoading(true) },
      );
      setProduct(fetched);
      setProvenance(provData);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load product details from the server.',
      );
    } finally {
      setIsSlowLoading(false);
      setIsLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!productId) {
        if (active) setIsLoading(false);
        return;
      }
      try {
        const [fetched, provData] = await withColdStartRetry(
          () =>
            Promise.all([
              api.getProduct(productId),
              api.getProductProvenance(productId).catch(() => null),
            ]),
          { onSlow: () => { if (active) setIsSlowLoading(true); } },
        );
        if (!active) return;
        setProduct(fetched);
        setProvenance(provData);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load product details from the server.',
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
  }, [productId]);

  if (isLoading) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }} role="status">
            <p style={{ color: 'var(--color-text-secondary)' }}>Loading product details...</p>
            {isSlowLoading && (
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', marginTop: '0.5rem' }}>
                Waking up marketplace service… This may take a few seconds on first load.
              </p>
            )}
          </div>
        </main>
      </>
    );
  }

  if (errorMessage) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
            <div role="alert" style={{ marginBottom: '1rem', color: '#b91c1c' }}>
              {errorMessage}
            </div>
            <button type="button" onClick={() => void loadProduct()}>
              Retry
            </button>
          </div>
        </main>
      </>
    );
  }

  if (!product) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
            <h1>Product Not Found</h1>
            <p style={{ color: 'var(--color-text-secondary)', margin: '1rem 0' }}>
              This handcrafted item could not be found or is no longer available.
            </p>
            <Link href="/browse">Return to Marketplace</Link>
          </div>
        </main>
      </>
    );
  }

  const primaryImage = product.images[0];

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <nav className={styles.breadcrumbs} aria-label="Breadcrumbs">
            <Link href="/">Home</Link> &gt; <Link href="/browse">Browse</Link> &gt;{' '}
            {product.originDistrict && (
              <>
                <Link href={`/browse?district=${product.originDistrict.toLowerCase()}`}>
                  {product.originDistrict}
                </Link>{' '}
                &gt;{' '}
              </>
            )}
            <span>{product.title}</span>
          </nav>

          <div
            className={styles.productLayout}
            data-product-detail="true"
            data-product-id={product.id}
          >
            {/* Gallery */}
            <div className={styles.gallery}>
              <div className={styles.mainImageWrapper}>
                {primaryImage && (
                  <Image
                    src={primaryImage.url}
                    alt={primaryImage.altText}
                    fill
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className={styles.mainImage}
                    data-product-thumbnail="true"
                    priority
                    unoptimized={!isOptimizedImageUrl(primaryImage.url)}
                  />
                )}
              </div>
            </div>

            {/* Product Details */}
            <div className={styles.details}>
              <div className={styles.badgeRow}>
                {product.originDistrict && (
                  <Badge variant="district">
                    <MapPin size={10} style={{ marginRight: 3 }} aria-hidden="true" />
                    {product.originDistrict}
                  </Badge>
                )}
                {product.category && (
                  <Badge variant="category">{product.category.replace('_', ' ')}</Badge>
                )}
                {product.isGiCraftItem && (
                  <Badge variant="gi">
                    <ShieldCheck size={10} style={{ marginRight: 3 }} aria-hidden="true" />
                    Statutory GI Verified
                  </Badge>
                )}
              </div>

              <span className={styles.artisanLink}>
                Artisan Guild: <strong>{product.artisanShopName}</strong>
              </span>

              <h1 className={styles.title}>{product.title}</h1>

              <div className={styles.price}>{formatPaise(product.priceInPaise)}</div>

              <p className={styles.description}>{product.description}</p>

              {/* Interactive Add to Cart & Wishlist */}
              <ProductActions product={product} />

              {/* Provenance Panel */}
              <div className={styles.provenancePanel}>
                <div className={styles.provenanceHeader}>
                  <Award size={20} style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
                  <span>Truth in Craft Provenance</span>
                </div>

                <div className={styles.provenanceList}>
                  <div className={styles.provenanceItem}>
                    <span className={styles.provenanceKey}>Origin Cluster:</span>
                    <span className={styles.provenanceVal}>
                      {product.originCluster}, {product.originDistrict}
                    </span>
                  </div>

                  <div className={styles.provenanceItem}>
                    <span className={styles.provenanceKey}>Verified Techniques:</span>
                    <span className={styles.provenanceVal}>{product.techniques.join(', ')}</span>
                  </div>

                  <div className={styles.provenanceItem}>
                    <span className={styles.provenanceKey}>Declared Materials:</span>
                    <span className={styles.provenanceVal}>
                      {product.materials?.join(', ') ?? product.fabric ?? 'Natural Handcrafted Materials'}
                    </span>
                  </div>

                  <div className={styles.provenanceItem}>
                    <span className={styles.provenanceKey}>GI Recognition:</span>
                    <span className={styles.provenanceVal}>
                      {product.isGiCraftItem ? 'Statutory Registered GI User' : 'Traditional Regional ODOP Art'}
                    </span>
                  </div>

                  <div className={styles.provenanceItem}>
                    <span className={styles.provenanceKey}>Artisan Attribution:</span>
                    <span className={styles.provenanceVal}>{product.attributionText}</span>
                  </div>

                  {provenance && (
                    <>
                      <div className={styles.provenanceItem}>
                        <span className={styles.provenanceKey}>Workshop Verification:</span>
                        <span className={styles.provenanceVal}>
                          {provenance.isVerifiedArtisan
                            ? `Verified Artisan (${provenance.artisan?.verificationTier.replace(/_/g, ' ')})`
                            : 'Unverified Reference Catalogue Entry'}
                        </span>
                      </div>

                      {provenance.officialCitation && (
                        <div className={styles.provenanceItem}>
                          <span className={styles.provenanceKey}>Official Gazette:</span>
                          <span className={styles.provenanceVal}>
                            {provenance.officialCitation.sourceCitation}
                          </span>
                        </div>
                      )}

                      {provenance.certificate && provenance.certificate.status === 'active' && (
                        <div className={styles.provenanceItem}>
                          <span className={styles.provenanceKey}>Certificate:</span>
                          <span className={styles.provenanceVal}>
                            <Link
                              href={`/provenance/${encodeURIComponent(provenance.certificate.certificateCode)}`}
                              style={{ color: 'var(--color-primary)', fontWeight: 600 }}
                            >
                              Verify {provenance.certificate.certificateCode} &rarr;
                            </Link>
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
