'use client';

import { useState, useRef, type ChangeEvent } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  UploadCloud,
  ShieldAlert,
  ArrowRight,
  Info,
  AlertTriangle,
} from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api } from '@/lib/api/client';
import { formatPaise } from '@/lib/utils/currency';
import type { VisualSearchResponse } from '@craftsure/shared-types';
import styles from './page.module.css';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export default function VisualSearchPage() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<{
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<VisualSearchResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runVisualSearch = async (payload: {
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  }) => {
    setIsSearching(true);
    setErrorMessage(null);
    try {
      const response = await api.visualSearch(payload);
      setResult(response);
    } catch (err) {
      setResult(null);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to reach the AI visual discovery service. Please try again.',
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setResult(null);

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMessage('Please upload a JPEG, PNG, or WebP image.');
      return;
    }

    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      setErrorMessage('Image file size must be between 1 byte and 5 MB.');
      return;
    }

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read selected image file.'));
        reader.readAsDataURL(file);
      });

      const payload = {
        imageBase64: dataUrl,
        mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
      };
      setPreviewUrl(dataUrl);
      setSelectedFileName(file.name);
      setLastPayload(payload);
      await runVisualSearch(payload);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to process selected image.');
    }
  };

  const topMatch = result?.topMatches[0] ?? null;

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <div className={styles.eyebrow}>
              <Sparkles size={14} aria-hidden="true" />
              <span>CLIP + FAISS Visual Craft Discovery</span>
            </div>
            <h1 className={styles.title}>Visual Craft &amp; Technique Search</h1>
            <p className={styles.subtitle}>
              Upload a photograph of any handcrafted textile, brassware, woodwork, or pottery piece
              to compute genuine CLIP visual embeddings and retrieve matching Uttar Pradesh crafts.
            </p>
          </header>

          <div className={styles.workspace}>
            <section className={styles.uploadPanel} aria-label="Image Upload">
              <h2 className={styles.panelTitle}>1. Upload Craft Photograph</h2>

              <div
                className={styles.dropzone}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
              >
                <UploadCloud size={36} style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
                <p className={styles.dropzoneText}>
                  <strong>Click to upload an image</strong> (JPEG, PNG, or WebP up to 5 MB)
                </p>
                <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                  Analyzed using OpenCLIP ViT-B-32 vision embeddings &amp; FAISS cosine similarity
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleFileUpload(e)}
                  style={{ display: 'none' }}
                />
              </div>

              {previewUrl && (
                <div style={{ marginTop: 16 }}>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                    Selected image: <strong>{selectedFileName}</strong>
                  </p>
                  <img
                    src={previewUrl}
                    alt={selectedFileName ?? 'Uploaded craft preview'}
                    style={{
                      width: '100%',
                      maxHeight: 220,
                      objectFit: 'contain',
                      borderRadius: 10,
                      border: '1px solid #e5e7eb',
                      background: '#fafafa',
                    }}
                  />
                </div>
              )}
            </section>

            <section className={styles.resultsPanel} aria-label="Visual Analysis Results">
              <h2 className={styles.panelTitle}>2. Visual Similarity Analysis</h2>

              {isSearching ? (
                <div className={styles.loadingState} role="status">
                  Computing CLIP visual embedding and searching FAISS craft index...
                </div>
              ) : errorMessage ? (
                <div
                  role="alert"
                  style={{
                    padding: 16,
                    borderRadius: 10,
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#b91c1c',
                    display: 'grid',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AlertTriangle size={18} />
                    <span>{errorMessage}</span>
                  </div>
                  {lastPayload && (
                    <div>
                      <button
                        type="button"
                        onClick={() => void runVisualSearch(lastPayload)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 6,
                          border: '1px solid #b91c1c',
                          background: '#fff',
                          color: '#b91c1c',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                      >
                        Retry Analysis
                      </button>
                    </div>
                  )}
                </div>
              ) : !result ? (
                <div style={{ padding: '2rem 0', color: 'var(--color-text-secondary)' }}>
                  Upload a craft image on the left to identify likely craft traditions, regions, and
                  visually similar marketplace items.
                </div>
              ) : result.status === 'unsupported_or_inconclusive' || !topMatch ? (
                <div className={styles.rejectionCard} role="status">
                  <ShieldAlert size={32} style={{ color: '#b45309' }} aria-hidden="true" />
                  <h3 style={{ margin: '8px 0 4px', color: '#92400e' }}>
                    Unsupported Craft or Inconclusive Match
                  </h3>
                  <p style={{ fontSize: 'var(--font-size-sm)', color: '#78350f', margin: '0 0 12px' }}>
                    The uploaded image did not exceed our out-of-distribution similarity threshold for
                    indexed Uttar Pradesh traditional crafts.
                  </p>
                  <Badge variant="status">
                    Calibrated Confidence: {Math.round(result.calibratedConfidence * 100)}% (Below
                    Threshold)
                  </Badge>
                </div>
              ) : (
                <div className={styles.matchResult}>
                  <div className={styles.confidenceHeader}>
                    <div>
                      <span className={styles.matchLabel}>Top Visual Craft Match</span>
                      <h3 className={styles.matchedCraftName}>{topMatch.craftName}</h3>
                      <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                        Primary Region: <strong>{topMatch.primaryDistrictName}, UP</strong>
                      </p>
                    </div>
                    <div className={styles.confidenceBadge}>
                      <span className={styles.confidenceValue}>
                        {Math.round(result.calibratedConfidence * 100)}%
                      </span>
                      <span className={styles.confidenceSub}>Calibrated Score</span>
                    </div>
                  </div>

                  {result.topMatches.length > 1 && (
                    <div style={{ marginBottom: 14 }}>
                      <span className={styles.matchLabel}>Other Candidate Crafts:</span>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                        {result.topMatches.slice(1).map((alt) => (
                          <Link
                            key={alt.craftSlug}
                            href={`/crafts/${alt.craftSlug}`}
                            style={{ textDecoration: 'none' }}
                          >
                            <Badge variant="category">
                              {alt.craftName} ({Math.round(alt.visualSimilarityScore * 100)}%)
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className={styles.techniquesBox}>
                    <span className={styles.matchLabel}>Associated Traditional Techniques:</span>
                    <div className={styles.techniqueTags}>
                      {topMatch.detectedTechniques.map((t) => (
                        <Badge key={t} variant="category">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {result.matchedProducts.length > 0 && (
                    <div className={styles.matchedProductBox}>
                      <span className={styles.matchLabel}>Matching Marketplace Listings:</span>
                      <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
                        {result.matchedProducts.slice(0, 3).map((product) => (
                          <div key={product.id} className={styles.productCard}>
                            <div className={styles.productDetails}>
                              <h4 className={styles.productTitle}>{product.title}</h4>
                              <p className={styles.productPrice}>
                                {formatPaise(product.priceInPaise)} &bull;{' '}
                                {product.originDistrict ?? topMatch.primaryDistrictName}
                              </p>
                              <Link
                                href={`/products/${product.id}`}
                                className={styles.viewProductLink}
                              >
                                View Product <ArrowRight size={14} aria-hidden="true" />
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: 14 }}>
                    <Link
                      href={`/browse?craft=${encodeURIComponent(topMatch.craftSlug)}`}
                      className={styles.viewProductLink}
                    >
                      Explore all {topMatch.craftName} listings <ArrowRight size={14} />
                    </Link>
                  </div>

                  <div className={styles.disclaimerBox}>
                    <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                    <p>{result.disclaimer}</p>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
