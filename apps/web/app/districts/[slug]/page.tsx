'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { MapPin, ShieldCheck, ArrowRight, ExternalLink } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api, type DistrictCraftLink } from '@/lib/api/client';
import { formatPaise } from '@/lib/utils/currency';
import type { District, Product } from '@craftsure/shared-types';
import styles from './page.module.css';

export default function DistrictDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === 'string' ? params.slug : '';

  const [district, setDistrict] = useState<District | null>(null);
  const [mappedCrafts, setMappedCrafts] = useState<DistrictCraftLink[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDistrict = useCallback(async () => {
    if (!slug) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [districtRes, productsRes] = await Promise.all([
        api.getDistrict(slug),
        api.getProducts({ district: slug }).catch(() => [] as Product[]),
      ]);
      if (!districtRes) {
        setDistrict(null);
        setMappedCrafts([]);
      } else {
        setDistrict(districtRes.district);
        setMappedCrafts(districtRes.crafts);
      }
      setProducts(productsRes);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load district details from the server.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!slug) {
        if (active) setIsLoading(false);
        return;
      }
      try {
        const [districtRes, productsRes] = await Promise.all([
          api.getDistrict(slug),
          api.getProducts({ district: slug }).catch(() => [] as Product[]),
        ]);
        if (!active) return;
        if (!districtRes) {
          setDistrict(null);
          setMappedCrafts([]);
        } else {
          setDistrict(districtRes.district);
          setMappedCrafts(districtRes.crafts);
        }
        setProducts(productsRes);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load district details from the server.',
        );
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [slug]);

  if (isLoading) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-secondary)' }}>Loading district details...</p>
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
            <button type="button" className={styles.primaryButton} onClick={() => void loadDistrict()}>
              Retry
            </button>
          </div>
        </main>
      </>
    );
  }

  if (!district) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
            <h1>District Not Found</h1>
            <p style={{ color: 'var(--color-text-secondary)', margin: '1rem 0' }}>
              This Uttar Pradesh craft district could not be found in our catalogue.
            </p>
            <Link href="/districts" className={styles.primaryButton}>
              Explore All Districts
            </Link>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.hero}>
            <nav className={styles.breadcrumbs} aria-label="Breadcrumbs">
              <Link href="/">Home</Link> &gt; <Link href="/districts">Districts</Link> &gt;{' '}
              <span>{district.name}</span>
            </nav>

            <div className={styles.badgeRow}>
              <Badge variant="district">
                <MapPin size={12} style={{ marginRight: 4 }} aria-hidden="true" />
                {district.division}
              </Badge>
              <Badge variant="status">ODOP Verified Cluster</Badge>
            </div>

            <h1 className={styles.title}>{district.name} Handicraft Heritage</h1>
            <p className={styles.overview}>{district.overview}</p>

            <div className={styles.actionRow}>
              <Link href={`/browse?district=${district.slug}`} className={styles.primaryButton}>
                Browse {district.name} Products
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <a
                href={district.odopPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.secondaryButton}
              >
                Official UP ODOP Portal
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </header>

          <section className={styles.section} aria-labelledby="crafts-heading">
            <h2 id="crafts-heading" className={styles.sectionTitle}>
              Traditional Crafts of {district.name}
            </h2>
            <p className={styles.sectionSubtitle}>
              Craft forms historically concentrated and legally associated with {district.name}{' '}
              district.
            </p>

            <div className={styles.craftsGrid}>
              {mappedCrafts.length > 0 ? (
                mappedCrafts.map((link) => (
                  <article key={link.craftSlug} className={styles.craftCard}>
                    <div className={styles.craftCardTop}>
                      <div>
                        <h3 className={styles.craftName}>{link.craftName}</h3>
                        <Badge variant="category">{link.category.replace('_', ' ')}</Badge>
                      </div>
                      {link.giRegistered && (
                        <Badge variant="gi">
                          <ShieldCheck size={12} style={{ marginRight: 3 }} aria-hidden="true" />
                          {link.giRegistrationNumber ?? 'GI Tagged'}
                        </Badge>
                      )}
                    </div>

                    <div className={styles.specBlock}>
                      <div className={styles.specRow}>
                        <span className={styles.specLabel}>Hub Status:</span>
                        <span className={styles.specValue}>
                          {link.associationType === 'primary_traditional_hub'
                            ? 'Primary Traditional Hub'
                            : 'Regional Secondary Cluster'}
                        </span>
                      </div>
                      <div className={styles.specRow}>
                        <span className={styles.specLabel}>ODOP Recognized:</span>
                        <span className={styles.specValue}>
                          {link.isOdopRecognized ? 'Yes' : 'No'}
                        </span>
                      </div>
                    </div>

                    <div className={styles.provenanceBox}>
                      <strong>Data Provenance:</strong> {link.sourceCitation}
                    </div>

                    <div className={styles.craftFooter}>
                      <Link href={`/crafts/${link.craftSlug}`} className={styles.craftLink}>
                        View Craft Guide &rarr;
                      </Link>
                      <Link
                        href={`/browse?craft=${link.craftSlug}&district=${district.slug}`}
                        className={styles.craftLink}
                      >
                        Shop this craft &rarr;
                      </Link>
                    </div>
                  </article>
                ))
              ) : (
                <div className={styles.craftCard}>
                  <div className={styles.craftCardTop}>
                    <h3 className={styles.craftName}>ODOP Priority Craft Products</h3>
                  </div>
                  <p className={styles.craftDescription}>
                    Products recognized under ODOP: {district.odopFocalCrafts.join(', ')}.
                  </p>
                  <p className={styles.provenanceBox}>
                    Verified on official UP ODOP portal:{' '}
                    <a
                      href={district.odopPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--color-primary)' }}
                    >
                      {district.odopPortalUrl}
                    </a>
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className={styles.section} aria-labelledby="products-heading">
            <h2 id="products-heading" className={styles.sectionTitle}>
              Products from {district.name}
            </h2>
            <p className={styles.sectionSubtitle}>
              Active catalogue items crafted in {district.name} district.
            </p>

            {products.length > 0 ? (
              <div className={styles.craftsGrid}>
                {products.map((product) => (
                  <Link
                    key={product.id}
                    href={`/products/${product.id}`}
                    className={styles.craftCard}
                    style={{ textDecoration: 'none', color: 'inherit' }}
                  >
                    <div className={styles.craftCardTop}>
                      <div>
                        <h3 className={styles.craftName}>{product.title}</h3>
                        {product.category && (
                          <Badge variant="category">{product.category.replace('_', ' ')}</Badge>
                        )}
                      </div>
                      {product.isGiCraftItem && <Badge variant="gi">GI Tagged</Badge>}
                    </div>
                    <p className={styles.craftDescription}>{product.description}</p>
                    <div className={styles.craftFooter}>
                      <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                        {formatPaise(product.priceInPaise)}
                      </span>
                      <span className={styles.craftLink}>View Product &rarr;</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <p style={{ color: 'var(--color-text-secondary)' }}>
                No active products are currently listed from {district.name}.
              </p>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
