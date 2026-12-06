
'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  CheckCircle,
  Clock,
  FileText,
  AlertTriangle,
  Lock,
  Package,
} from 'lucide-react';

import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import {
  api,
  ApiClientError,
  type AdminAuditLogEntry,
  type ModeratedProduct,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { formatPaise } from '@/lib/utils/currency';

import type {
  ApprovalStatus,
  VerificationTier,
  GiAuthorizationStatus,
  ArtisanProfile,
} from '@craftsure/shared-types';

import styles from './page.module.css';

export default function AdminConsolePage() {
  const {
    user,
    profile,
    token,
    isLoading: authLoading,
    profileError,
    refreshProfile,
  } = useAuth();

  const isPlatformAdmin = profile?.role === 'platform_admin';
  const isStoreAdmin = profile?.role === 'store_admin';
  const isAdmin = isStoreAdmin || isPlatformAdmin;

  const [authError, setAuthError] = useState<string | null>(null);
  const [auditLoadWarning, setAuditLoadWarning] = useState<string | null>(null);
  const [artisans, setArtisans] = useState<ArtisanProfile[]>([]);
  const [selectedArtisan, setSelectedArtisan] =
    useState<ArtisanProfile | null>(null);
  const [auditFeedback, setAuditFeedback] = useState<string | null>(null);
  const [isErrorFeedback, setIsErrorFeedback] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [loadedForToken, setLoadedForToken] = useState<string | null>(null);

  // Product Moderation Tab State
  const [activeTab, setActiveTab] = useState<'verifications' | 'products'>('verifications');
  const [productFilter, setProductFilter] = useState<'draft' | 'active' | 'archived' | 'all'>('draft');
  const [adminProducts, setAdminProducts] = useState<ModeratedProduct[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ModeratedProduct | null>(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isModeratingProduct, setIsModeratingProduct] = useState(false);

  const isLoading = Boolean(
    token && isAdmin && loadedForToken !== token,
  );

  // Load persisted artisan verification queue
  useEffect(() => {
    if (!token || !isAdmin) {
      return;
    }

    let mounted = true;

    async function fetchAdminQueue(activeToken: string) {
      try {
        const liveArtisans =
          await api.getAdminVerifications(activeToken);

        if (!mounted) return;

        setAuthError(null);
        setArtisans(liveArtisans);

        setSelectedArtisan((prev) => {
          if (!liveArtisans.length) return null;

          if (prev) {
            const updatedMatch = liveArtisans.find(
              (artisan) => artisan.id === prev.id,
            );

            if (updatedMatch) return updatedMatch;
          }

          return liveArtisans[0] ?? null;
        });
      } catch (err) {
        if (!mounted) return;

        if (
          err instanceof ApiClientError &&
          (err.status === 401 || err.status === 403)
        ) {
          setAuthError(
            err.message ||
              'Access denied. Store Admin or Platform Admin role required.',
          );
        } else {
          setAuthError(
            (err as Error).message ||
              'Failed to load verification queue from database.',
          );
        }

        setLoadedForToken(activeToken);
        return;
      }

      // Audit logs are available only to Platform Admins.
      if (isPlatformAdmin) {
        try {
          const liveLogs =
            await api.getAdminAuditLogs(activeToken);

          if (mounted) {
            setAuditLoadWarning(null);
            setAuditLogs(liveLogs);
          }
        } catch (err) {
          if (mounted) {
            setAuditLoadWarning(
              err instanceof Error
                ? `Audit logs unavailable: ${err.message}`
                : 'Unable to load platform audit logs.',
            );
          }
        }
      } else if (mounted) {
        setAuditLogs([]);
      }

      if (mounted) {
        setLoadedForToken(activeToken);
      }
    }

    void fetchAdminQueue(token);

    return () => {
      mounted = false;
    };
  }, [token, isAdmin, isPlatformAdmin]);

  // Update verification decisions
  const handleUpdate = async (
    field:
      | 'approvalStatus'
      | 'verificationTier'
      | 'giAuthorizationStatus',
    value: string,
  ) => {
    if (!selectedArtisan) return;

    if (
      field === 'giAuthorizationStatus' &&
      !isPlatformAdmin
    ) {
      setIsErrorFeedback(true);
      setAuditFeedback(
        'Statutory GI authorization can only be modified by Platform Administrators.',
      );
      return;
    }

    if (!token) {
      setIsErrorFeedback(true);
      setAuditFeedback(
        'Authentication token missing. Please sign in again.',
      );
      return;
    }

    const previousArtisan = { ...selectedArtisan };

    const updated: ArtisanProfile = {
      ...selectedArtisan,
      [field]: value,
    };

    setSelectedArtisan(updated);

    setArtisans((prev) =>
      prev.map((artisan) =>
        artisan.id === updated.id ? updated : artisan,
      ),
    );

    try {
      const decisionPayload: {
        approvalStatus?: ApprovalStatus;
        verificationTier?: VerificationTier;
        giAuthorizationStatus?: GiAuthorizationStatus;
        approvalNote?: string;
      } = {
        ...(field === 'approvalStatus' && {
          approvalStatus: value as ApprovalStatus,
        }),
        ...(field === 'verificationTier' && {
          verificationTier: value as VerificationTier,
        }),
        ...(field === 'giAuthorizationStatus' && {
          giAuthorizationStatus: value as GiAuthorizationStatus,
        }),
        approvalNote: `Decision updated to ${value} via Admin Console.`,
      };

      const persistedArtisan =
        await api.updateVerificationDecision(
          selectedArtisan.id,
          decisionPayload,
          token,
        );

      setSelectedArtisan(persistedArtisan);

      setArtisans((prev) =>
        prev.map((artisan) =>
          artisan.id === persistedArtisan.id
            ? persistedArtisan
            : artisan,
        ),
      );

      if (isPlatformAdmin) {
        try {
          const freshLogs =
            await api.getAdminAuditLogs(token);

          setAuditLogs(freshLogs);
        } catch {
          // Audit refresh failure does not undo a successful decision.
        }
      }

      setIsErrorFeedback(false);

      setAuditFeedback(
        `Updated ${field} to "${value}". Persisted to database & admin audit trail.`,
      );
    } catch (err) {
      // Restore previous data if server rejects the update.
      setSelectedArtisan(previousArtisan);

      setArtisans((prev) =>
        prev.map((artisan) =>
          artisan.id === previousArtisan.id
            ? previousArtisan
            : artisan,
        ),
      );

      setIsErrorFeedback(true);

      setAuditFeedback(
        `Failed to update decision: ${(err as Error).message}`,
      );
    }

    setTimeout(() => setAuditFeedback(null), 4000);
  };

  const loadAdminProducts = useCallback(
    async (activeToken: string, statusFilter: string) => {
      setProductsLoading(true);
      setProductsError(null);
      try {
        const items = await api.getAdminProducts(activeToken, statusFilter);
        setAdminProducts(items);
        setSelectedProduct((prev) => {
          if (!items.length) return null;
          if (prev) {
            const matched = items.find((p) => p.id === prev.id);
            if (matched) return matched;
          }
          return items[0] ?? null;
        });
      } catch (err) {
        setProductsError(
          err instanceof Error ? err.message : 'Failed to load products for moderation.',
        );
      } finally {
        setProductsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeTab !== 'products' || !token || !isAdmin) return;
    let active = true;
    void (async () => {
      try {
        const items = await api.getAdminProducts(token, productFilter);
        if (!active) return;
        setProductsError(null);
        setAdminProducts(items);
        setSelectedProduct((prev) => {
          if (!items.length) return null;
          if (prev) {
            const matched = items.find((p) => p.id === prev.id);
            if (matched) return matched;
          }
          return items[0] ?? null;
        });
      } catch (err) {
        if (!active) return;
        setProductsError(
          err instanceof Error ? err.message : 'Failed to load products for moderation.',
        );
      } finally {
        if (active) setProductsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeTab, productFilter, token, isAdmin]);

  const handleModerateProduct = async (decision: 'approve' | 'reject') => {
    if (!selectedProduct || !token) return;
    const trimmedReason = rejectReason.trim();
    if (decision === 'reject' && trimmedReason.length < 3) {
      setIsErrorFeedback(true);
      setAuditFeedback('Please provide a rejection reason (at least 3 characters).');
      return;
    }

    setIsModeratingProduct(true);
    try {
      const result = await api.moderateAdminProduct(
        selectedProduct.id,
        {
          decision,
          ...(trimmedReason ? { reason: trimmedReason } : {}),
        },
        token,
      );

      setIsErrorFeedback(false);
      setAuditFeedback(
        decision === 'approve'
          ? `Approved and published "${result.product.title}".`
          : `Rejected "${result.product.title}" with recorded reason.`,
      );
      setRejectReason('');
      if (isPlatformAdmin && result.audit) {
        setAuditLogs((prev) => [result.audit, ...prev]);
      }
      await loadAdminProducts(token, productFilter);
    } catch (err) {
      setIsErrorFeedback(true);
      setAuditFeedback(
        err instanceof Error ? err.message : 'Failed to moderate product.',
      );
    } finally {
      setIsModeratingProduct(false);
    }
  };

  // Authentication loading screen
  if (authLoading) {
    return (
      <>
        <Header />

        <main className={styles.main} id="main-content">
          <div className={`container ${styles.stateContainer}`}>
            <div
              className={styles.loadingCard}
              role="status"
            >
              <span
                className={styles.loadingSpinner}
                aria-hidden="true"
              />

              <p className={styles.stateText}>
                Verifying administrative credentials...
              </p>
            </div>
          </div>
        </main>
      </>
    );
  }

  // Profile verification error
  if (user && profileError) {
    return (
      <>
        <Header />

        <main className={styles.main} id="main-content">
          <div className={`container ${styles.stateContainer}`}>
            <div className={styles.stateCard} role="alert">
              <div className={styles.stateIcon}>
                <AlertTriangle size={26} />
              </div>

              <span className={styles.stateEyebrow}>
                Account verification
              </span>

              <h1 className={styles.stateTitle}>
                Administrative Verification Unavailable
              </h1>

              <p className={styles.stateDescription}>
                {profileError}
              </p>

              <button
                type="button"
                className={styles.primaryAction}
                onClick={() => void refreshProfile()}
              >
                Retry Verification
              </button>
            </div>
          </div>
        </main>
      </>
    );
  }

  // Restrict access to non-admin users
  if (!user || !isAdmin) {
    return (
      <>
        <Header />

        <main className={styles.main} id="main-content">
          <div className={`container ${styles.stateContainer}`}>
            <div className={styles.stateCard} role="alert">
              <div className={styles.stateIcon}>
                <Lock size={25} />
              </div>

              <span className={styles.stateEyebrow}>
                Restricted area
              </span>

              <h1 className={styles.stateTitle}>
                Access Denied
              </h1>

              <p className={styles.stateDescription}>
                {!user
                  ? 'You must be signed in with an administrator account to view the verification console.'
                  : `Your account (${profile?.email ?? user.email}) does not have administrative permissions. Store Admin or Platform Admin privileges are required.`}
              </p>

              <div className={styles.stateActions}>
                {!user ? (
                  <Link
                    href="/auth/sign-in?returnUrl=/admin"
                    className={styles.primaryAction}
                  >
                    Sign In as Administrator
                  </Link>
                ) : (
                  <Link
                    href="/browse"
                    className={styles.secondaryAction}
                  >
                    Return to Catalogue
                  </Link>
                )}
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  // Admin Dashboard
  return (
    <>
      <Header />

      <main className={styles.main} id="main-content">
        <div className="container">

          {/* Dashboard Header */}
          <header className={styles.header}>
            <div className={styles.eyebrow}>
              <ShieldCheck size={14} style={{ marginRight: 4 }} />

              {isPlatformAdmin
                ? 'Platform Administration & Provenance Audit'
                : 'Store Administration & Artisan Review'}
            </div>

            <h1 className={styles.title}>
              GI Verification & Artisan Audit Console
            </h1>

            <p className={styles.subtitle}>
              Decoupled review console. Never infer approval
              status, artisan identity tier, or statutory GI
              rights from one another.
            </p>
          </header>

          {/* Authentication Error */}
          {authError && (
            <div
              className={styles.alertBanner}
              role="alert"
            >
              <AlertTriangle size={20} />

              <span>
                <strong>
                  Administrative Access Error:
                </strong>{' '}
                {authError}
              </span>
            </div>
          )}

          {/* Audit Warning */}
          {auditLoadWarning && (
            <div
              className={styles.warningBanner}
              role="status"
            >
              <AlertTriangle size={18} />
              <span>{auditLoadWarning}</span>
            </div>
          )}

          {/* Success / Error Feedback */}
          {auditFeedback && (
            <div
              className={`${styles.feedbackBanner} ${
                isErrorFeedback ? styles.feedbackError : ''
              }`}
              role="status"
            >
              {isErrorFeedback ? (
                <AlertTriangle
                  size={18}
                  style={{ color: '#b91c1c' }}
                />
              ) : (
                <CheckCircle
                  size={18}
                  style={{ color: 'var(--color-success)' }}
                />
              )}

              <span>{auditFeedback}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={activeTab === 'verifications' ? styles.primaryAction : styles.secondaryAction}
              onClick={() => setActiveTab('verifications')}
            >
              <ShieldCheck size={16} /> Artisan Verifications ({artisans.length})
            </button>
            <button
              type="button"
              className={activeTab === 'products' ? styles.primaryAction : styles.secondaryAction}
              onClick={() => {
                setProductsLoading(true);
                setActiveTab('products');
              }}
            >
              <Package size={16} /> Product Moderation
            </button>
          </div>

          {activeTab === 'products' ? (
            <div className={styles.layout}>
              <aside className={styles.sidebar}>
                <h2 className={styles.sidebarTitle}>
                  Products Queue ({adminProducts.length})
                </h2>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                  {(
                    [
                      { key: 'draft', label: 'Pending' },
                      { key: 'active', label: 'Published' },
                      { key: 'archived', label: 'Rejected' },
                      { key: 'all', label: 'All' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={
                        productFilter === tab.key ? styles.primaryAction : styles.secondaryAction
                      }
                      style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                      onClick={() => {
                        setProductsLoading(true);
                        setProductFilter(tab.key);
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {productsLoading && (
                  <p className={styles.helperText}>Loading products for moderation...</p>
                )}

                {productsError && (
                  <div role="alert" style={{ color: '#b91c1c', fontSize: '0.88rem', marginBottom: 10 }}>
                    <p style={{ margin: '0 0 8px' }}>{productsError}</p>
                    <button
                      type="button"
                      className={styles.secondaryAction}
                      onClick={() => token && void loadAdminProducts(token, productFilter)}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {!productsLoading && !productsError && adminProducts.length === 0 && (
                  <p className={styles.helperText}>
                    No products found in this moderation status.
                  </p>
                )}

                <div className={styles.artisanList}>
                  {adminProducts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`${styles.artisanCard} ${
                        selectedProduct?.id === item.id ? styles.artisanCardActive : ''
                      }`}
                      onClick={() => setSelectedProduct(item)}
                    >
                      <span className={styles.shopName}>{item.title}</span>
                      <span className={styles.helperText} style={{ display: 'block', marginTop: 4 }}>
                        {item.artisanShopName ?? 'Workshop'} &bull; {formatPaise(item.priceInPaise)}{' '}
                        &bull; {item.status === 'draft' ? 'Pending Review' : item.status}
                      </span>
                    </button>
                  ))}
                </div>
              </aside>

              <section className={styles.detailPanel}>
                {selectedProduct ? (
                  <div className={styles.cardBox}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginBottom: 12,
                      }}
                    >
                      <div>
                        <h2 className={styles.cardBoxTitle} style={{ marginBottom: 4 }}>
                          {selectedProduct.title}
                        </h2>
                        <p className={styles.cardBoxDesc} style={{ margin: 0 }}>
                          Workshop: <strong>{selectedProduct.artisanShopName ?? 'Unassigned'}</strong>{' '}
                          &bull; District: {selectedProduct.originDistrict ?? 'Uttar Pradesh'}
                        </p>
                      </div>
                      <Badge variant={selectedProduct.status === 'active' ? 'gi' : 'district'}>
                        {selectedProduct.status === 'draft'
                          ? 'Pending Review'
                          : selectedProduct.status}
                      </Badge>
                    </div>

                    <p style={{ lineHeight: 1.6, marginBottom: 16 }}>
                      {selectedProduct.description}
                    </p>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: 10,
                        marginBottom: 16,
                        fontSize: '0.9rem',
                      }}
                    >
                      <div>
                        <strong>Price:</strong> {formatPaise(selectedProduct.priceInPaise)}
                      </div>
                      <div>
                        <strong>Stock:</strong> {selectedProduct.stockCount}
                      </div>
                      <div>
                        <strong>Category:</strong>{' '}
                        {(selectedProduct.category ?? 'other').replace(/_/g, ' ')}
                      </div>
                      <div>
                        <strong>Craft:</strong> {selectedProduct.craftType}
                      </div>
                      <div>
                        <strong>GI Item:</strong> {selectedProduct.isGiCraftItem ? 'Yes' : 'No'}
                      </div>
                    </div>

                    {selectedProduct.moderationNote && (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: 8,
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          marginBottom: 16,
                          fontSize: '0.88rem',
                        }}
                      >
                        <strong>Last Moderation Note:</strong> {selectedProduct.moderationNote}
                      </div>
                    )}

                    <label style={{ display: 'grid', gap: 6, marginBottom: 14, fontSize: '0.9rem' }}>
                      <span>Moderation Note / Rejection Reason</span>
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Required when rejecting (e.g., Clarify fabric composition and dimensions)"
                        style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                      />
                    </label>

                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={styles.primaryAction}
                        disabled={isModeratingProduct}
                        onClick={() => void handleModerateProduct('approve')}
                      >
                        Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryAction}
                        disabled={isModeratingProduct}
                        onClick={() => void handleModerateProduct('reject')}
                      >
                        Reject with Reason
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.cardBox}>
                    <h2 className={styles.cardBoxTitle}>Select a Product to Moderate</h2>
                    <p className={styles.cardBoxDesc}>
                      Choose a product from the queue to inspect its craft details, price, and
                      stock, then approve or reject it with a recorded reason.
                    </p>
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className={styles.layout}>

            {/* Artisan Sidebar */}
            <aside className={styles.sidebar}>
              <h2 className={styles.sidebarTitle}>
                Artisans for Review ({artisans.length})
              </h2>

              {isLoading && (
                <p className={styles.helperText}>
                  Loading persisted verification queue...
                </p>
              )}

              {!isLoading &&
                artisans.length === 0 &&
                !authError && (
                  <p className={styles.helperText}>
                    No persisted artisan applications were found
                    in the database.
                  </p>
                )}

              <div className={styles.artisanList}>
                {artisans.map((artisan) => (
                  <button
                    key={artisan.id}
                    type="button"
                    className={`${styles.artisanCard} ${
                      selectedArtisan?.id === artisan.id
                        ? styles.artisanCardActive
                        : ''
                    }`}
                    onClick={() =>
                      setSelectedArtisan(artisan)
                    }
                  >
                    <span className={styles.shopName}>
                      {artisan.shopName}
                    </span>

                    <span className={styles.districtName}>
                      {artisan.location.city} •{' '}
                      {artisan.craftSpecializations[0] ?? 'Craft'}
                    </span>

                    <div className={styles.badgeRow}>
                      <Badge variant="status">
                        {artisan.approvalStatus}
                      </Badge>

                      <Badge variant="gi">
                        {artisan.giAuthorizationStatus.replace(
                          '_',
                          ' ',
                        )}
                      </Badge>
                    </div>
                  </button>
                ))}
              </div>
            </aside>

            {/* Artisan Details */}
            <section className={styles.detailPane}>
              {selectedArtisan ? (
                <>
                  <div className={styles.detailHeader}>
                    <div>
                      <h2 className={styles.detailTitle}>
                        {selectedArtisan.shopName}
                      </h2>

                      <span className={styles.detailDistrict}>
                        {selectedArtisan.location.city} District
                        {' • '}
                        {selectedArtisan.craftSpecializations.join(
                          ', ',
                        )}
                      </span>
                    </div>

                    <div className={styles.idBox}>
                      ID: {selectedArtisan.id}
                    </div>
                  </div>

                  {/* Store Operations */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>
                      1. Store Operations (ApprovalStatus)
                    </h3>

                    <p className={styles.cardBoxDesc}>
                      Controls whether the artisan can list
                      products and receive customer orders.
                    </p>

                    <div className={styles.btnGroup}>
                      {(
                        [
                          'pending',
                          'approved',
                          'suspended',
                          'rejected',
                        ] as ApprovalStatus[]
                      ).map((status) => (
                        <button
                          key={status}
                          type="button"
                          className={`${styles.controlBtn} ${
                            selectedArtisan.approvalStatus === status
                              ? styles.controlBtnActive
                              : ''
                          }`}
                          onClick={() =>
                            handleUpdate('approvalStatus', status)
                          }
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Identity Verification */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>
                      2. Identity Vetting (VerificationTier)
                    </h3>

                    <p className={styles.cardBoxDesc}>
                      Pehchan Card:{' '}
                      <strong>
                        {selectedArtisan.artisanPehchanCardNumber ??
                          'None provided'}
                      </strong>
                    </p>

                    <div className={styles.btnGroup}>
                      {(
                        [
                          'unverified',
                          'phone_verified',
                          'identity_verified',
                          'master_craftsperson',
                        ] as VerificationTier[]
                      ).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          className={`${styles.controlBtn} ${
                            selectedArtisan.verificationTier === tier
                              ? styles.controlBtnActive
                              : ''
                          }`}
                          onClick={() =>
                            handleUpdate('verificationTier', tier)
                          }
                        >
                          {tier.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* GI Authorization */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>
                      3. Statutory GI Rights (GiAuthorizationStatus)
                    </h3>

                    <p className={styles.cardBoxDesc}>
                      Authorized User No:{' '}
                      <strong>
                        {selectedArtisan.giAuthorizedUserNumber ??
                          'None provided'}
                      </strong>

                      <br />

                      <em>
                        Non-negotiable rule: GI badge appears on
                        products ONLY when authorized user
                        certificate is validated.
                      </em>
                    </p>

                    {isPlatformAdmin ? (
                      <div className={styles.btnGroup}>
                        {(
                          [
                            'none',
                            'applied',
                            'submitted_for_review',
                            'gi_authorized_user',
                            'rejected',
                            'revoked',
                          ] as GiAuthorizationStatus[]
                        ).map((status) => (
                          <button
                            key={status}
                            type="button"
                            className={`${styles.controlBtn} ${
                              selectedArtisan.giAuthorizationStatus ===
                              status
                                ? styles.controlBtnActive
                                : ''
                            }`}
                            onClick={() =>
                              handleUpdate(
                                'giAuthorizationStatus',
                                status,
                              )
                            }
                          >
                            {status.replace(/_/g, ' ')}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className={styles.permissionNotice}>
                        <Lock size={15} />

                        <span>
                          Current GI status:{' '}
                          <strong>
                            {selectedArtisan.giAuthorizationStatus.replace(
                              /_/g,
                              ' ',
                            )}
                          </strong>
                          . Statutory GI authorization controls
                          are restricted to Platform Administrators.
                        </span>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className={styles.cardBox}>
                  <h2 className={styles.cardBoxTitle}>
                    Select an Artisan Application
                  </h2>

                  <p className={styles.cardBoxDesc}>
                    {isLoading
                      ? 'Loading persisted artisan applications...'
                      : 'Select an artisan record from the queue to inspect verification credentials and record decisions.'}
                  </p>
                </div>
              )}

              {/* Platform Admin Audit Trail */}
              {isPlatformAdmin && auditLogs.length > 0 && (
                <div className={styles.cardBox}>
                  <div className={styles.auditHeading}>
                    <FileText size={17} />

                    <h3 className={styles.cardBoxTitle}>
                      Recent Administrative Audit Trail
                    </h3>
                  </div>

                  <div className={styles.auditList}>
                    {auditLogs.slice(0, 5).map((log) => (
                      <div
                        key={log.id}
                        className={styles.auditItem}
                      >
                        <div className={styles.auditMeta}>
                          <span>
                            Actor: <strong>{log.actorId}</strong>
                          </span>

                          <span>
                            <Clock
                              size={12}
                              style={{
                                verticalAlign: 'middle',
                                marginRight: 2,
                              }}
                            />
                            {new Date(
                              log.timestamp,
                            ).toLocaleTimeString()}
                          </span>
                        </div>

                        <div>
                          Action: <code>{log.action}</code> on{' '}
                          <strong>{log.targetId}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
          )}
        </div>
      </main>
    </>
  );
}


