'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminCertificateDto,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

const PAGE_SIZE = 20;

export default function AdminProvenancePage() {
  const { profile, token } = useAuth();
  const [certificates, setCertificates] = useState<AdminCertificateDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [issueProductId, setIssueProductId] = useState('');
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [revokeReasons, setRevokeReasons] = useState<Record<string, string>>({});
  const [pendingRevoke, setPendingRevoke] = useState<AdminCertificateDto | null>(null);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadCertificates = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAdminCertificates(token, {
        page,
        pageSize: PAGE_SIZE,
        status: statusFilter,
      });
      setCertificates(result.items);
      setTotal(result.total);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load provenance certificates.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, page, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadCertificates();
    });
    return () => {
      active = false;
    };
  }, [loadCertificates]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleConfirmIssue = async () => {
    if (!token || !issueProductId.trim() || submittingKey) {
      return;
    }
    setSubmittingKey('issue');
    setFeedback(null);
    try {
      const issued = await api.issueProductCertificate(issueProductId.trim(), token);
      setIssueProductId('');
      setConfirmIssue(false);
      await loadCertificates();
      setFeedback({
        type: 'success',
        message: `Issued provenance certificate ${issued.certificateCode}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to issue provenance certificate.',
      });
      setConfirmIssue(false);
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!token || !pendingRevoke || submittingKey) {
      return;
    }
    const reason = (revokeReasons[pendingRevoke.id] ?? '').trim();
    if (!reason) {
      setFeedback({
        type: 'error',
        message: 'A revocation reason is required.',
      });
      setPendingRevoke(null);
      return;
    }
    setSubmittingKey(`revoke:${pendingRevoke.id}`);
    setFeedback(null);
    try {
      const revoked = await api.revokeProductCertificate(pendingRevoke.id, reason, token);
      setPendingRevoke(null);
      await loadCertificates();
      setFeedback({
        type: 'success',
        message: `Revoked certificate ${revoked.certificateCode}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to revoke provenance certificate.',
      });
      setPendingRevoke(null);
    } finally {
      setSubmittingKey(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Provenance &amp; Certificates</h1>
        <p className={styles.subtitle}>
          Issue cryptographic authenticity certificates for verified artisan products and
          revoke compromised or superseded certificates.
        </p>
      </header>

      <section className={styles.panel} aria-label="Issue provenance certificate">
        <h2 className={styles.panelTitle}>Issue Certificate</h2>
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="issue-product-id" className={styles.label}>
              Product ID
            </label>
            <input
              id="issue-product-id"
              type="text"
              className={styles.input}
              value={issueProductId}
              onChange={(e) => setIssueProductId(e.target.value)}
              placeholder="Enter verified product ID..."
            />
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={!issueProductId.trim() || submittingKey !== null}
            onClick={() => setConfirmIssue(true)}
          >
            Issue Certificate
          </button>
        </div>

        {confirmIssue && (
          <div className={styles.confirmBox} role="region" aria-label="Confirm certificate issuance">
            <p>
              Confirm issuing a provenance certificate for product{' '}
              <strong>{issueProductId.trim()}</strong>?
            </p>
            <div className={styles.rowActions}>
              <button
                type="button"
                className="btn-primary"
                disabled={submittingKey === 'issue'}
                onClick={() => void handleConfirmIssue()}
              >
                {submittingKey === 'issue' ? 'Issuing...' : 'Confirm Issuance'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={submittingKey === 'issue'}
                onClick={() => setConfirmIssue(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      <section className={styles.panel} aria-label="Certificate filters">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="cert-status-filter" className={styles.label}>
              Filter by status
            </label>
            <select
              id="cert-status-filter"
              className={styles.select}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'active' | 'revoked');
                setPage(1);
              }}
            >
              <option value="all">All certificates</option>
              <option value="active">Active</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError}
        >
          {feedback.message}
        </div>
      )}

      {loading ? (
        <div className={styles.panel} role="status" aria-live="polite">
          Loading provenance certificates...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadCertificates()}
          >
            Retry
          </button>
        </div>
      ) : certificates.length === 0 ? (
        <div className={styles.panel}>No provenance certificates match this filter.</div>
      ) : (
        <section className={styles.panel} aria-label="Provenance certificates list">
          <h2 className={styles.panelTitle}>Certificates ({total})</h2>
          <div className={styles.list}>
            {certificates.map((cert) => {
              const isConfirming = pendingRevoke?.id === cert.id;
              return (
                <article key={cert.id} className={styles.cardRow}>
                  <div className={styles.rowMain}>
                    <h3 className={styles.rowTitle}>{cert.certificateCode}</h3>
                    <p className={styles.rowMeta}>
                      Product: {cert.productTitle ?? cert.productId} · Artisan:{' '}
                      {cert.artisanShopName ?? cert.artisanId}
                    </p>
                    <p className={styles.rowMeta}>
                      Status: <strong>{cert.status}</strong> · Tier: {cert.verificationTier}{' '}
                      · GI: {cert.giAuthorizationStatus}
                    </p>
                    {cert.revocationReason && (
                      <p className={styles.rowMeta}>
                        Revocation reason: {cert.revocationReason}
                      </p>
                    )}
                  </div>

                  {cert.status === 'active' && (
                    <div className={styles.toolbar}>
                      <div className={styles.field}>
                        <label htmlFor={`revoke-reason-${cert.id}`} className={styles.label}>
                          Revocation reason
                        </label>
                        <input
                          id={`revoke-reason-${cert.id}`}
                          type="text"
                          className={styles.input}
                          value={revokeReasons[cert.id] ?? ''}
                          onChange={(e) =>
                            setRevokeReasons((prev) => ({
                              ...prev,
                              [cert.id]: e.target.value,
                            }))
                          }
                          placeholder="Required reason for revocation..."
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={
                          !(revokeReasons[cert.id] ?? '').trim() || submittingKey !== null
                        }
                        onClick={() => setPendingRevoke(cert)}
                      >
                        Revoke Certificate
                      </button>
                    </div>
                  )}

                  {isConfirming && (
                    <div className={styles.confirmBox} role="region" aria-label="Confirm certificate revocation">
                      <p>
                        Confirm revoking certificate <strong>{cert.certificateCode}</strong>?
                      </p>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={submittingKey === `revoke:${cert.id}`}
                          onClick={() => void handleConfirmRevoke()}
                        >
                          {submittingKey === `revoke:${cert.id}`
                            ? 'Revoking...'
                            : 'Confirm Revocation'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={submittingKey === `revoke:${cert.id}`}
                          onClick={() => setPendingRevoke(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <div className={styles.pagination}>
            <span>
              Page {page} of {totalPages}
            </span>
            <div className={styles.rowActions}>
              <button
                type="button"
                className="btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
