'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, ArrowRight, Layers, Sparkles, MapPin } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api, type CraftDistrictLink } from '@/lib/api/client';
import { formatPaise } from '@/lib/utils/currency';
import type { CraftDefinition, Product } from '@craftsure/shared-types';
import styles from './page.module.css';

export default function CraftDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === 'string' ? params.slug : '';

  const [craft, setCraft] = useState<CraftDefinition | null>(null);
  const [associatedDistricts, setAssociatedDistricts] = useState<CraftDistrictLink[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadCraft = useCallback(async () => {
    if (!slug) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [craftRes, productsRes] = await Promise.all([
        api.getCraft(slug),
        api.getProducts({ craft: slug }).catch(() => [] as Product[]),
      ]);
      if (!craftRes) {
        setCraft(null);
        setAssociatedDistricts([]);
      } else {
        setCraft(craftRes.craft);
        setAssociatedDistricts(craftRes.districts);
      }
      setProducts(productsRes);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load craft details from the server.',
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
        const [craftRes, productsRes] = await Promise.all([
          api.getCraft(slug),
          api.getProducts({ craft: slug }).catch(() => [] as Product[]),
        ]);
        if (!active) return;
        if (!craftRes) {
          setCraft(null);
          setAssociatedDistricts([]);
        } else {
          setCraft(craftRes.craft);
          setAssociatedDistricts(craftRes.districts);
        }
        setProducts(productsRes);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load craft details from the server.',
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
            <p style={{ color: 'var(--color-text-secondary)' }}>Loading craft details...</p>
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
            <button type="button" className={styles.primaryButton} onClick={() => void loadCraft()}>
              Retry
            </button>
          </div>
        </main>
      </>
    );
  }

  if (!craft) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
            <h1>Craft Not Found</h1>
            <p style={{ color: 'var(--color-text-secondary)', margin: '1rem 0' }}>
              This traditional craft guide could not be found in our catalogue.
            </p>
            <Link href="/crafts" className={styles.primaryButton}>
              Explore All Crafts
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
              <Link href="/">Home</Link> &gt; <Link href="/crafts">Crafts</Link> &gt;{' '}
              <span>{craft.name}</span>
            </nav>

            <div className={styles.badgeRow}>
              <Badge variant="category">{craft.category.replace('_', ' ')}</Badge>
              {craft.giRegistered && (
                <Badge variant="gi">
                  <ShieldCheck size={12} style={{ marginRight: 4 }} aria-hidden="true" />
                  GI Tagged: {craft.giRegistrationNumber} ({craft.giRegistrationYear})
                </Badge>
              )}
            </div>

            <h1 className={styles.title}>{craft.name}</h1>
            <p className={styles.description}>{craft.description}</p>

            <div className={styles.actionRow}>
              <Link href={`/browse?craft=${craft.slug}`} className={styles.primaryButton}>
                Shop Authentic {craft.name}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </header>

          <section className={styles.section} aria-labelledby="history-heading">
            <h2 id="history-heading" className={styles.sectionTitle}>
              Historical &amp; Cultural Context
            </h2>
            <div className={styles.proseBox}>
              <p>{craft.historicalContext}</p>
            </div>

            <div className={styles.twoCol}>
              <div className={styles.specCard}>
                <h3 className={styles.specCardTitle}>
                  <Sparkles size={18} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />
                  Traditional Techniques
                </h3>
                <ul className={styles.specList}>
                  {craft.standardTechniques.map((tech) => (
                    <li key={tech} className={styles.specItem}>
                      <span className={styles.bullet}>&bull;</span>
                      <span>{tech}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={styles.specCard}>
                <h3 className={styles.specCardTitle}>
                  <Layers size={18} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />
                  Typical Authentic Materials
                </h3>
                <ul className={styles.specList}>
                  {craft.typicalMaterials.map((mat) => (
                    <li key={mat} className={styles.specItem}>
                      <span className={styles.bullet}>&bull;</span>
                      <span>{mat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section className={styles.section} aria-labelledby="districts-heading">
            <h2 id="districts-heading" className={styles.sectionTitle}>
              Geographical Hubs &amp; ODOP Associations
            </h2>

            {associatedDistricts.length > 0 ? (
              <div className={styles.districtsGrid}>
                {associatedDistricts.map((link) => (
                  <div key={link.districtSlug} className={styles.districtCard}>
                    <div className={styles.districtCardTop}>
                      <h3 className={styles.districtCardTitle}>{link.districtName}</h3>
                      <Badge variant="district">
                        <MapPin size={10} style={{ marginRight: 3 }} aria-hidden="true" />
                        {link.associationType === 'primary_traditional_hub'
                          ? 'Primary Hub'
                          : 'Secondary Cluster'}
                      </Badge>
                    </div>
                    {link.division && (
                      <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)' }}>
                        {link.division}
                      </p>
                    )}
                    <p className={styles.provenanceText}>
                      <strong>Official Gazette:</strong> {link.sourceCitation}
                    </p>
                    <div style={{ marginTop: 'var(--space-3)' }}>
                      <Link
                        href={`/districts/${link.districtSlug}`}
                        style={{
                          fontSize: 'var(--font-size-xs)',
                          fontWeight: 600,
                          color: 'var(--color-primary)',
                        }}
                      >
                        Explore {link.districtName} district &rarr;
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: 'var(--color-text-secondary)' }}>
                No district associations recorded yet for this craft.
              </p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="products-heading">
            <h2 id="products-heading" className={styles.sectionTitle}>
              Available {craft.name} Products
            </h2>

            {products.length > 0 ? (
              <div className={styles.districtsGrid}>
                {products.map((product) => (
                  <Link
                    key={product.id}
                    href={`/products/${product.id}`}
                    className={styles.districtCard}
                    style={{ textDecoration: 'none', color: 'inherit' }}
                  >
                    <div className={styles.districtCardTop}>
                      <h3 className={styles.districtCardTitle}>{product.title}</h3>
                      {product.isGiCraftItem && <Badge variant="gi">GI Tagged</Badge>}
                    </div>
                    <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)' }}>
                      {product.description}
                    </p>
                    <p style={{ marginTop: 'var(--space-3)', fontWeight: 600, color: 'var(--color-primary)' }}>
                      {formatPaise(product.priceInPaise)}
                    </p>
                  </Link>
                ))}
              </div>
            ) : (
              <p style={{ color: 'var(--color-text-secondary)' }}>
                No active products are currently listed under {craft.name}.
              </p>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
