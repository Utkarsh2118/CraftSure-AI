'use client';

import { useState, useRef, type ChangeEvent, type CSSProperties, type DragEvent } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  UploadCloud,
  ShieldAlert,
  ArrowRight,
  Info,
  AlertTriangle,
  RefreshCw,
  Trash2,
  MapPin,
  CheckCircle2,
  Image as ImageIcon,
} from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api } from '@/lib/api/client';
import { formatPaise } from '@/lib/utils/currency';
import type { VisualSearchResponse } from '@craftsure/shared-types';
import styles from './page.module.css';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RING_RADIUS = 36;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export default function VisualSearchPage() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<{
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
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

  const processSelectedFile = async (file: File) => {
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

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedFile(file);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processSelectedFile(file);
  };

  const handleRemoveImage = () => {
    setPreviewUrl(null);
    setSelectedFileName(null);
    setLastPayload(null);
    setResult(null);
    setErrorMessage(null);
  };

  const topMatch = result?.topMatches[0] ?? null;
  const confidencePercent = result ? Math.round(result.calibratedConfidence * 100) : 0;
  const strokeDashoffset =
    RING_CIRCUMFERENCE - (Math.min(100, Math.max(0, confidencePercent)) / 100) * RING_CIRCUMFERENCE;

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          {/* 1. HERO SECTION */}
          <header className={styles.hero}>
            <div className={styles.eyebrow}>
              <Sparkles size={14} aria-hidden="true" />
              <span>AI-POWERED CRAFT DISCOVERY</span>
            </div>
            <h1 className={styles.title}>Discover the Craft Behind Every Creation</h1>
            <p className={styles.subtitle}>
              Upload a photograph of any handcrafted textile, brassware, carved wood, or pottery
              piece to identify regional traditions, artisan techniques, and curated marketplace
              creations.
            </p>
            <div className={styles.heroMeta} aria-label="Supported capabilities">
              <span className={styles.metaItem}>
                <CheckCircle2 size={14} aria-hidden="true" />
                OpenCLIP ViT-B-32 Vision
              </span>
              <span className={styles.metaDot} aria-hidden="true" />
              <span className={styles.metaItem}>12+ Uttar Pradesh Craft Traditions</span>
              <span className={styles.metaDot} aria-hidden="true" />
              <span className={styles.metaItem}>JPEG, PNG, WebP · Up to 5 MB</span>
            </div>
          </header>

          {/* 2 & 3. MAIN WORKSPACE */}
          <div className={styles.workspace}>
            {/* IMAGE UPLOAD CARD */}
            <section className={styles.panel} aria-label="Image Upload">
              <div className={styles.panelHeader}>
                <span className={styles.stepIndex}>01</span>
                <div>
                  <h2 className={styles.panelTitle}>Upload Craft Photograph</h2>
                  <p className={styles.panelSub}>
                    Clear, well-lit close-ups of weave, motif, or surface finish work best.
                  </p>
                </div>
              </div>

              <div
                className={`${styles.dropzone} ${isDragging ? styles.dropzoneActive : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={(e) => void handleDrop(e)}
                role="button"
                tabIndex={0}
                aria-label="Upload craft photograph"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <div className={styles.uploadIconBadge}>
                  <UploadCloud size={28} aria-hidden="true" />
                </div>
                <p className={styles.dropzonePrompt}>
                  <strong>Drag &amp; drop your image here</strong>, or{' '}
                  <span className={styles.browseAccent}>browse files</span>
                </p>
                <p className={styles.dropzoneHint}>
                  Supports JPEG, PNG, and WebP &middot; Maximum file size 5 MB
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleFileUpload(e)}
                  className={styles.hiddenInput}
                />
              </div>

              {previewUrl && (
                <div className={styles.previewCard}>
                  <div className={styles.previewHeader}>
                    <div className={styles.fileMeta}>
                      <ImageIcon size={15} aria-hidden="true" />
                      <span className={styles.fileName} title={selectedFileName ?? undefined}>
                        {selectedFileName ?? 'Selected craft photograph'}
                      </span>
                    </div>
                    <div className={styles.previewActions}>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className={styles.ghostBtn}
                        disabled={isSearching}
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className={styles.removeBtn}
                        disabled={isSearching}
                        aria-label="Remove selected image"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>

                  <div className={styles.previewFrame}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrl}
                      alt={selectedFileName ?? 'Uploaded craft preview'}
                      className={styles.previewImage}
                    />
                    {isSearching && (
                      <div
                        className={styles.scanOverlay}
                        data-testid="visual-search-scan-overlay"
                        aria-hidden="true"
                      >
                        <div className={styles.scanBeam} />
                      </div>
                    )}
                  </div>

                  {lastPayload && (
                    <button
                      type="button"
                      onClick={() => void runVisualSearch(lastPayload)}
                      disabled={isSearching}
                      className={styles.scanBtn}
                    >
                      <RefreshCw
                        size={16}
                        className={isSearching ? styles.spinIcon : undefined}
                        aria-hidden="true"
                      />
                      <span>{isSearching ? 'Analyzing Craft...' : 'Re-analyze Craft'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* ANALYSIS RESULTS PANEL */}
            <section className={styles.panel} aria-label="Visual Analysis Results">
              <div className={styles.panelHeader}>
                <span className={styles.stepIndex}>02</span>
                <div>
                  <h2 className={styles.panelTitle}>Visual Similarity Analysis</h2>
                  <p className={styles.panelSub}>
                    Stylistic heritage match ranked by cosine similarity.
                  </p>
                </div>
              </div>

              {isSearching ? (
                <div className={styles.loadingCard} role="status" aria-live="polite">
                  <div className={styles.loadingSpinner} aria-hidden="true" />
                  <h3 className={styles.loadingTitle}>Analyzing Visual Signature</h3>
                  <p className={styles.loadingText}>
                    Computing CLIP visual embedding and searching the FAISS craft heritage index...
                  </p>
                </div>
              ) : errorMessage ? (
                <div className={styles.errorCard} role="alert">
                  <div className={styles.errorHeader}>
                    <AlertTriangle size={20} aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                  {lastPayload && (
                    <button
                      type="button"
                      onClick={() => void runVisualSearch(lastPayload)}
                      className={styles.retryBtn}
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      <span>Retry Analysis</span>
                    </button>
                  )}
                </div>
              ) : !result ? (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIcon}>
                    <Sparkles size={24} aria-hidden="true" />
                  </div>
                  <h3 className={styles.emptyTitle}>Ready to Identify Your Craft</h3>
                  <p className={styles.emptyText}>
                    Upload a craft photograph to view the closest Uttar Pradesh heritage craft,
                    associated traditional techniques, and matching marketplace listings.
                  </p>
                  <ol className={styles.guideList}>
                    <li>Upload a JPEG, PNG, or WebP photograph (up to 5 MB).</li>
                    <li>CLIP extracts visual patterns, motifs, and textures.</li>
                    <li>Explore verified techniques and artisan creations.</li>
                  </ol>
                </div>
              ) : result.status === 'unsupported_or_inconclusive' || !topMatch ? (
                <div className={styles.rejectionCard} role="status">
                  <div className={styles.rejectionIcon}>
                    <ShieldAlert size={28} aria-hidden="true" />
                  </div>
                  <h3 className={styles.rejectionTitle}>Unsupported Craft or Inconclusive Match</h3>
                  <p className={styles.rejectionText}>
                    The uploaded image did not exceed our out-of-distribution similarity threshold for
                    indexed Uttar Pradesh traditional crafts.
                  </p>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div
                      className={styles.progressFillMuted}
                      style={{ width: `${Math.min(100, Math.max(4, confidencePercent))}%` }}
                    />
                  </div>
                  <Badge variant="status">
                    Calibrated Confidence: {confidencePercent}% (Below Threshold)
                  </Badge>
                </div>
              ) : (
                <div className={styles.matchResult}>
                  <div className={styles.matchHero}>
                    <div className={styles.matchIdentity}>
                      <span className={styles.matchEyebrow}>TOP VISUAL CRAFT MATCH</span>
                      <h3 className={styles.matchedCraftName}>{topMatch.craftName}</h3>
                      <p className={styles.regionRow}>
                        <MapPin size={15} aria-hidden="true" />
                        <span>
                          Primary Region: <strong>{topMatch.primaryDistrictName}, UP</strong>
                        </span>
                      </p>
                    </div>

                    <div
                      className={styles.scoreRingWrapper}
                      aria-label={`Calibrated similarity score ${confidencePercent}%`}
                    >
                      <svg className={styles.scoreRing} viewBox="0 0 88 88" aria-hidden="true">
                        <circle
                          className={styles.ringTrack}
                          cx="44"
                          cy="44"
                          r={RING_RADIUS}
                          strokeWidth="6"
                        />
                        <circle
                          className={styles.ringFill}
                          cx="44"
                          cy="44"
                          r={RING_RADIUS}
                          strokeWidth="6"
                          strokeDasharray={RING_CIRCUMFERENCE}
                          strokeDashoffset={strokeDashoffset}
                          style={
                            {
                              '--ring-circumference': RING_CIRCUMFERENCE,
                              '--ring-target-offset': strokeDashoffset,
                            } as CSSProperties
                          }
                        />
                      </svg>
                      <div className={styles.ringCenter}>
                        <span className={styles.confidenceValue}>{confidencePercent}%</span>
                        <span className={styles.confidenceSub}>Score</span>
                      </div>
                    </div>
                  </div>

                  {result.topMatches.length > 1 && (
                    <div className={styles.sectionBlock}>
                      <span className={styles.blockLabel}>Other Candidate Crafts</span>
                      <div className={styles.chipRow}>
                        {result.topMatches.slice(1).map((alt) => (
                          <Link
                            key={alt.craftSlug}
                            href={`/crafts/${alt.craftSlug}`}
                            className={styles.candidateChip}
                          >
                            <span>{alt.craftName}</span>
                            <span className={styles.candidatePct}>
                              {Math.round(alt.visualSimilarityScore * 100)}%
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className={styles.sectionBlock}>
                    <span className={styles.blockLabel}>Associated Traditional Techniques</span>
                    <div className={styles.chipRow}>
                      {topMatch.detectedTechniques.map((t) => (
                        <Badge key={t} variant="category">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div className={styles.exploreRow}>
                    <Link
                      href={`/browse?craft=${encodeURIComponent(topMatch.craftSlug)}`}
                      className={styles.exploreBtn}
                    >
                      <span>Explore all {topMatch.craftName} listings</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>

                  <div className={styles.disclaimerBox}>
                    <Info size={16} className={styles.disclaimerIcon} aria-hidden="true" />
                    <p>{result.disclaimer}</p>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* 4. PRODUCT DISCOVERY SECTION */}
          {result && result.status === 'similarity_match' && result.matchedProducts.length > 0 && (
            <section className={styles.productsSection} aria-label="Matching Marketplace Creations">
              <div className={styles.productsHeader}>
                <div>
                  <span className={styles.matchEyebrow}>CURATED MARKETPLACE MATCHES</span>
                  <h2 className={styles.productsTitle}>Visually Similar Creations</h2>
                </div>
                {topMatch && (
                  <Link
                    href={`/browse?craft=${encodeURIComponent(topMatch.craftSlug)}`}
                    className={styles.viewAllLink}
                  >
                    <span>View full collection</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                )}
              </div>

              <div className={styles.productsGrid}>
                {result.matchedProducts.slice(0, 3).map((product) => {
                  const primaryImage =
                    product.images?.find((img) => img.isPrimary)?.url ??
                    product.images?.[0]?.thumbnailUrl ??
                    product.images?.[0]?.url ??
                    null;

                  return (
                    <article key={product.id} className={styles.productCard}>
                      <div className={styles.productImageWrap}>
                        {primaryImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={primaryImage}
                            alt={product.title}
                            className={styles.productImage}
                          />
                        ) : (
                          <div className={styles.productImageFallback} aria-hidden="true">
                            <ImageIcon size={24} />
                          </div>
                        )}
                        {product.isGiCraftItem && (
                          <span className={styles.giTag}>GI Certified</span>
                        )}
                      </div>

                      <div className={styles.productBody}>
                        <span className={styles.productOrigin}>
                          {product.originDistrict ?? topMatch?.primaryDistrictName ?? 'Uttar Pradesh'}
                          {product.artisanShopName ? ` · ${product.artisanShopName}` : ''}
                        </span>
                        <h3 className={styles.productTitle}>{product.title}</h3>
                        <div className={styles.productFooter}>
                          <span className={styles.productPrice}>
                            {formatPaise(product.priceInPaise)}
                          </span>
                          <Link href={`/products/${product.id}`} className={styles.viewProductLink}>
                            <span>View Product</span>
                            <ArrowRight size={14} aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>
    </>
  );
}
