'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { ShieldCheck, CheckCircle, Clock, FileText, AlertTriangle, Lock } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api, ApiClientError, type AdminAuditLogEntry } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import type {
  ApprovalStatus,
  VerificationTier,
  GiAuthorizationStatus,
  ArtisanProfile,
} from '@craftsure/shared-types';
import styles from './page.module.css';

export default function AdminConsolePage() {
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();
  const isPlatformAdmin = profile?.role === 'platform_admin';
  const isStoreAdmin = profile?.role === 'store_admin';
  const isAdmin = isStoreAdmin || isPlatformAdmin;

  const [authError, setAuthError] = useState<string | null>(null);
  const [auditLoadWarning, setAuditLoadWarning] = useState<string | null>(null);
  const [artisans, setArtisans] = useState<ArtisanProfile[]>([]);
  const [selectedArtisan, setSelectedArtisan] = useState<ArtisanProfile | null>(null);
  const [auditFeedback, setAuditFeedback] = useState<string | null>(null);
  const [isErrorFeedback, setIsErrorFeedback] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [loadedForToken, setLoadedForToken] = useState<string | null>(null);

  const isLoading = Boolean(token && isAdmin && loadedForToken !== token);

  useEffect(() => {
    if (!token || !isAdmin) {
      return;
    }

    let mounted = true;

    async function fetchAdminQueue(activeToken: string) {
      try {
        const liveArtisans = await api.getAdminVerifications(activeToken);
        if (!mounted) return;
        setAuthError(null);
        setArtisans(liveArtisans);
        setSelectedArtisan((prev) => {
          if (!liveArtisans.length) return null;
          if (prev) {
            const updatedMatch = liveArtisans.find((a) => a.id === prev.id);
            if (updatedMatch) return updatedMatch;
          }
          return liveArtisans[0] ?? null;
        });
      } catch (err) {
        if (!mounted) return;
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
          setAuthError(err.message || 'Access denied. Store Admin or Platform Admin role required.');
        } else {
          setAuthError((err as Error).message || 'Failed to load verification queue from database.');
        }
        setLoadedForToken(activeToken);
        return;
      }

      // Platform Admin ONLY: fetch audit logs independently so an audit failure never aborts verification loading
      if (isPlatformAdmin) {
        try {
          const liveLogs = await api.getAdminAuditLogs(activeToken);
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

  const handleUpdate = async (
    field: 'approvalStatus' | 'verificationTier' | 'giAuthorizationStatus',
    value: string,
  ) => {
    if (!selectedArtisan) return;

    if (field === 'giAuthorizationStatus' && !isPlatformAdmin) {
      setIsErrorFeedback(true);
      setAuditFeedback('Statutory GI authorization can only be modified by Platform Administrators.');
      return;
    }

    if (!token) {
      setIsErrorFeedback(true);
      setAuditFeedback('Authentication token missing. Please sign in again.');
      return;
    }

    const previousArtisan = { ...selectedArtisan };
    const updated: ArtisanProfile = {
      ...selectedArtisan,
      [field]: value,
    };
    setSelectedArtisan(updated);
    setArtisans((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));

    try {
      const decisionPayload: {
        approvalStatus?: ApprovalStatus;
        verificationTier?: VerificationTier;
        giAuthorizationStatus?: GiAuthorizationStatus;
        approvalNote?: string;
      } = {
        ...(field === 'approvalStatus' && { approvalStatus: value as ApprovalStatus }),
        ...(field === 'verificationTier' && { verificationTier: value as VerificationTier }),
        ...(field === 'giAuthorizationStatus' && { giAuthorizationStatus: value as GiAuthorizationStatus }),
        approvalNote: `Decision updated to ${value} via Admin Console.`,
      };

      const persistedArtisan = await api.updateVerificationDecision(
        selectedArtisan.id,
        decisionPayload,
        token,
      );

      setSelectedArtisan(persistedArtisan);
      setArtisans((prev) => prev.map((a) => (a.id === persistedArtisan.id ? persistedArtisan : a)));

      if (isPlatformAdmin) {
        try {
          const freshLogs = await api.getAdminAuditLogs(token);
          setAuditLogs(freshLogs);
        } catch {
          // Non-fatal: decision succeeded even if audit-log refresh encountered a transient error
        }
      }

      setIsErrorFeedback(false);
      setAuditFeedback(`Updated ${field} to "${value}". Persisted to database & admin audit trail.`);
    } catch (err) {
      // Revert optimistic update on server rejection
      setSelectedArtisan(previousArtisan);
      setArtisans((prev) => prev.map((a) => (a.id === previousArtisan.id ? previousArtisan : a)));
      setIsErrorFeedback(true);
      setAuditFeedback(`Failed to update decision: ${(err as Error).message}`);
    }

    setTimeout(() => setAuditFeedback(null), 4000);
  };

  if (authLoading) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem' }}>
              Verifying administrative credentials...
            </p>
          </div>
        </main>
      </>
    );
  }

  if (user && profileError) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', maxWidth: 560, margin: '0 auto', textAlign: 'center' }}>
            <div
              role="alert"
              style={{
                padding: '36px 28px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 12,
                color: '#991b1b',
              }}
            >
              <AlertTriangle size={48} style={{ color: '#dc2626', marginBottom: 16 }} />
              <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 12, color: '#991b1b' }}>
                Administrative Verification Unavailable
              </h1>
              <p style={{ fontSize: '0.95rem', color: '#7f1d1d', marginBottom: 24, lineHeight: 1.5 }}>
                {profileError}
              </p>
              <button
                type="button"
                onClick={() => void refreshProfile()}
                style={{
                  padding: '10px 20px',
                  background: '#b91c1c',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 6,
                  fontWeight: 500,
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                }}
              >
                Retry Verification
              </button>
            </div>
          </div>
        </main>
      </>
    );
  }

  if (!user || !isAdmin) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', maxWidth: 560, margin: '0 auto', textAlign: 'center' }}>
            <div
              role="alert"
              style={{
                padding: '36px 28px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 12,
                color: '#991b1b',
              }}
            >
              <AlertTriangle size={48} style={{ color: '#dc2626', marginBottom: 16 }} />
              <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 12, color: '#991b1b' }}>
                Access Denied
              </h1>
              <p style={{ fontSize: '0.95rem', color: '#7f1d1d', marginBottom: 24, lineHeight: 1.5 }}>
                {!user
                  ? 'You must be signed in with an administrator account to view the verification console.'
                  : `Your account (${profile?.email ?? user.email}) does not have administrative permissions. Store Admin or Platform Admin privileges are required.`}
              </p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
                {!user ? (
                  <Link
                    href="/auth/sign-in?returnUrl=/admin"
                    style={{
                      padding: '10px 20px',
                      background: '#b91c1c',
                      color: '#ffffff',
                      borderRadius: 6,
                      textDecoration: 'none',
                      fontWeight: 500,
                      fontSize: '0.9rem',
                    }}
                  >
                    Sign In as Administrator
                  </Link>
                ) : (
                  <Link
                    href="/browse"
                    style={{
                      padding: '10px 20px',
                      background: 'var(--color-primary, #8b2500)',
                      color: '#ffffff',
                      borderRadius: 6,
                      textDecoration: 'none',
                      fontWeight: 500,
                      fontSize: '0.9rem',
                    }}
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

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <div className={styles.eyebrow}>
              <ShieldCheck size={14} style={{ marginRight: 4 }} />
              {isPlatformAdmin
                ? 'Platform Administration & Provenance Audit'
                : 'Store Administration & Artisan Review'}
            </div>
            <h1 className={styles.title}>GI Verification & Artisan Audit Console</h1>
            <p className={styles.subtitle}>
              Decoupled review console. Never infer approval status, artisan identity tier, or
              statutory GI rights from one another.
            </p>
          </header>

          {authError && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '16px 20px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 8,
                color: '#b91c1c',
                marginBottom: 24,
              }}
            >
              <AlertTriangle size={20} />
              <span>
                <strong>Administrative Access Error:</strong> {authError}
              </span>
            </div>
          )}

          {auditLoadWarning && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '12px 16px',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: 8,
                color: '#92400e',
                marginBottom: 20,
                fontSize: '0.9rem',
              }}
            >
              <AlertTriangle size={18} />
              <span>{auditLoadWarning}</span>
            </div>
          )}

          {auditFeedback && (
            <div
              className={styles.feedbackBanner}
              role="status"
              style={
                isErrorFeedback
                  ? {
                      background: '#fef2f2',
                      borderColor: '#fecaca',
                      color: '#b91c1c',
                    }
                  : undefined
              }
            >
              {isErrorFeedback ? (
                <AlertTriangle size={18} style={{ color: '#b91c1c' }} />
              ) : (
                <CheckCircle size={18} style={{ color: 'var(--color-success)' }} />
              )}
              <span>{auditFeedback}</span>
            </div>
          )}

          <div className={styles.layout}>
            {/* List */}
            <aside className={styles.sidebar}>
              <h2 className={styles.sidebarTitle}>Artisans for Review ({artisans.length})</h2>
              {isLoading && (
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                  Loading persisted verification queue...
                </p>
              )}
              {!isLoading && artisans.length === 0 && !authError && (
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
                  No persisted artisan applications were found in the database.
                </p>
              )}
              <div className={styles.artisanList}>
                {artisans.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`${styles.artisanCard} ${selectedArtisan?.id === a.id ? styles.artisanCardActive : ''}`}
                    onClick={() => setSelectedArtisan(a)}
                  >
                    <span className={styles.shopName}>{a.shopName}</span>
                    <span className={styles.districtName}>
                      {a.location.city} • {a.craftSpecializations[0] ?? 'Craft'}
                    </span>
                    <div className={styles.badgeRow}>
                      <Badge variant="status">{a.approvalStatus}</Badge>
                      <Badge variant="gi">{a.giAuthorizationStatus.replace('_', ' ')}</Badge>
                    </div>
                  </button>
                ))}
              </div>
            </aside>

            {/* Details & State Machine Controls */}
            <section className={styles.detailPane}>
              {selectedArtisan ? (
                <>
                  <div className={styles.detailHeader}>
                    <div>
                      <h2 className={styles.detailTitle}>{selectedArtisan.shopName}</h2>
                      <span className={styles.detailDistrict}>
                        {selectedArtisan.location.city} District • {selectedArtisan.craftSpecializations.join(', ')}
                      </span>
                    </div>
                    <div className={styles.idBox}>ID: {selectedArtisan.id}</div>
                  </div>

                  {/* State Machine 1: ApprovalStatus */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>1. Store Operations (ApprovalStatus)</h3>
                    <p className={styles.cardBoxDesc}>
                      Controls whether the artisan can list products and receive customer orders.
                    </p>
                    <div className={styles.btnGroup}>
                      {(['pending', 'approved', 'suspended', 'rejected'] as ApprovalStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`${styles.controlBtn} ${selectedArtisan.approvalStatus === st ? styles.controlBtnActive : ''}`}
                          onClick={() => handleUpdate('approvalStatus', st)}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* State Machine 2: VerificationTier */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>2. Identity Vetting (VerificationTier)</h3>
                    <p className={styles.cardBoxDesc}>
                      Pehchan Card:{' '}
                      <strong>{selectedArtisan.artisanPehchanCardNumber ?? 'None provided'}</strong>
                    </p>
                    <div className={styles.btnGroup}>
                      {(
                        ['unverified', 'phone_verified', 'identity_verified', 'master_craftsperson'] as VerificationTier[]
                      ).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          className={`${styles.controlBtn} ${selectedArtisan.verificationTier === tier ? styles.controlBtnActive : ''}`}
                          onClick={() => handleUpdate('verificationTier', tier)}
                        >
                          {tier.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* State Machine 3: GiAuthorizationStatus (Platform Admin Only) */}
                  <div className={styles.cardBox}>
                    <h3 className={styles.cardBoxTitle}>
                      3. Statutory GI Rights (GiAuthorizationStatus)
                    </h3>
                    <p className={styles.cardBoxDesc}>
                      Authorized User No:{' '}
                      <strong>{selectedArtisan.giAuthorizedUserNumber ?? 'None provided'}</strong>
                      <br />
                      <em>
                        Non-negotiable rule: GI badge appears on products ONLY when authorized user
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
                        ).map((gi) => (
                          <button
                            key={gi}
                            type="button"
                            className={`${styles.controlBtn} ${selectedArtisan.giAuthorizationStatus === gi ? styles.controlBtnActive : ''}`}
                            onClick={() => handleUpdate('giAuthorizationStatus', gi)}
                          >
                            {gi.replace(/_/g, ' ')}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '10px 12px',
                          borderRadius: 6,
                          background: 'var(--color-surface)',
                          border: '1px solid var(--color-border)',
                          fontSize: '0.85rem',
                          color: 'var(--color-text-muted)',
                        }}
                      >
                        <Lock size={15} />
                        <span>
                          Current GI status:{' '}
                          <strong>{selectedArtisan.giAuthorizationStatus.replace(/_/g, ' ')}</strong>.
                          Statutory GI authorization controls are restricted to Platform Administrators.
                        </span>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className={styles.cardBox}>
                  <h2 className={styles.cardBoxTitle}>Select an Artisan Application</h2>
                  <p className={styles.cardBoxDesc}>
                    {isLoading
                      ? 'Loading persisted artisan applications...'
                      : 'Select an artisan record from the queue to inspect verification credentials and record decisions.'}
                  </p>
                </div>
              )}

              {/* Recent Audit Trail (Platform Admin Only) */}
              {isPlatformAdmin && auditLogs.length > 0 && (
                <div className={styles.cardBox}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                    <FileText size={16} style={{ color: 'var(--color-primary)' }} />
                    <h3 className={styles.cardBoxTitle} style={{ margin: 0 }}>
                      Recent Administrative Audit Trail
                    </h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.85rem' }}>
                    {auditLogs.slice(0, 5).map((log) => (
                      <div
                        key={log.id}
                        style={{
                          padding: '8px 12px',
                          background: 'var(--color-surface)',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)', fontSize: '0.75rem', marginBottom: 2 }}>
                          <span>Actor: <strong>{log.actorId}</strong></span>
                          <span><Clock size={12} style={{ verticalAlign: 'middle', marginRight: 2 }} />{new Date(log.timestamp).toLocaleTimeString()}</span>
                        </div>
                        <div>
                          Action: <code>{log.action}</code> on <strong>{log.targetId}</strong>
                        </div>
                      </div>
                    ))}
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
