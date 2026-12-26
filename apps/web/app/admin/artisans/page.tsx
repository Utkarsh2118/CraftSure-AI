'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
} from '@/lib/api/client';
import type {
  ApprovalStatus,
  ArtisanProfile,
  GiAuthorizationStatus,
  VerificationTier,
} from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

interface DecisionDraft {
  approvalStatus: ApprovalStatus;
  verificationTier: VerificationTier;
  giAuthorizationStatus: GiAuthorizationStatus;
  approvalNote: string;
}

export default function AdminArtisansPage() {
  const { profile, token } = useAuth();
  const [artisans, setArtisans] = useState<ArtisanProfile[]>([]);
  const [statusFilter, setStatusFilter] = useState<ApprovalStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DecisionDraft>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadArtisans = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await api.getAdminVerifications(token);
      setArtisans(items);
      const nextDrafts: Record<string, DecisionDraft> = {};
      for (const artisan of items) {
        nextDrafts[artisan.id] = {
          approvalStatus: artisan.approvalStatus,
          verificationTier: artisan.verificationTier,
          giAuthorizationStatus: artisan.giAuthorizationStatus,
          approvalNote: artisan.approvalNote ?? '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load artisan verifications.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadArtisans();
    });
    return () => {
      active = false;
    };
  }, [loadArtisans]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const visibleArtisans =
    statusFilter === 'all'
      ? artisans
      : artisans.filter((item) => item.approvalStatus === statusFilter);

  const handleSubmitDecision = async (artisan: ArtisanProfile) => {
    if (!token || submittingId) {
      return;
    }
    const draft = drafts[artisan.id];
    if (!draft) {
      return;
    }
    setSubmittingId(artisan.id);
    setFeedback(null);
    try {
      const updated = await api.updateVerificationDecision(
        artisan.id,
        {
          approvalStatus: draft.approvalStatus,
          verificationTier: draft.verificationTier,
          giAuthorizationStatus: draft.giAuthorizationStatus,
          ...(draft.approvalNote.trim()
            ? { approvalNote: draft.approvalNote.trim() }
            : {}),
        },
        token,
      );
      setArtisans((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setConfirmingId(null);
      setFeedback({
        type: 'success',
        message: `Saved verification decision for ${updated.shopName} (${updated.approvalStatus}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to update artisan verification.',
      });
      setConfirmingId(null);
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Artisan Verification &amp; GI Credentials</h1>
        <p className={styles.subtitle}>
          Review artisan applications, assign verification tiers, and manage Geographical
          Indication (GI) authorization statuses.
        </p>
      </header>

      <section className={styles.panel} aria-label="Artisan status filter">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="artisan-status-filter" className={styles.label}>
              Filter by approval status
            </label>
            <select
              id="artisan-status-filter"
              className={styles.select}
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ApprovalStatus | 'all')
              }
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="suspended">Suspended</option>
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
          Loading artisan verification queue...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadArtisans()}>
            Retry
          </button>
        </div>
      ) : visibleArtisans.length === 0 ? (
        <div className={styles.panel}>No artisan profiles match this status.</div>
      ) : (
        <section className={styles.panel} aria-label="Artisan verification list">
          <h2 className={styles.panelTitle}>Artisans ({visibleArtisans.length})</h2>
          <div className={styles.list}>
            {visibleArtisans.map((artisan) => {
              const draft = drafts[artisan.id] ?? {
                approvalStatus: artisan.approvalStatus,
                verificationTier: artisan.verificationTier,
                giAuthorizationStatus: artisan.giAuthorizationStatus,
                approvalNote: artisan.approvalNote ?? '',
              };
              const isConfirming = confirmingId === artisan.id;
              return (
                <article key={artisan.id} className={styles.cardRow}>
                  <div className={styles.rowMain}>
                    <h3 className={styles.rowTitle}>{artisan.shopName}</h3>
                    <p className={styles.rowMeta}>
                      Location: {artisan.location.city}, {artisan.location.state} · Cluster:{' '}
                      {artisan.clusterOrVillage || 'N/A'}
                    </p>
                    <p className={styles.rowMeta}>
                      Pehchan Card: {artisan.artisanPehchanCardNumber || 'Not provided'} · GI
                      Number: {artisan.giAuthorizedUserNumber || 'Not provided'}
                    </p>
                  </div>

                  <div className={styles.toolbar}>
                    <div className={styles.field}>
                      <label htmlFor={`approval-${artisan.id}`} className={styles.label}>
                        Approval status
                      </label>
                      <select
                        id={`approval-${artisan.id}`}
                        className={styles.select}
                        value={draft.approvalStatus}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [artisan.id]: {
                              ...draft,
                              approvalStatus: e.target.value as ApprovalStatus,
                            },
                          }))
                        }
                      >
                        <option value="pending">pending</option>
                        <option value="approved">approved</option>
                        <option value="rejected">rejected</option>
                        <option value="suspended">suspended</option>
                      </select>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor={`tier-${artisan.id}`} className={styles.label}>
                        Verification tier
                      </label>
                      <select
                        id={`tier-${artisan.id}`}
                        className={styles.select}
                        value={draft.verificationTier}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [artisan.id]: {
                              ...draft,
                              verificationTier: e.target.value as VerificationTier,
                            },
                          }))
                        }
                      >
                        <option value="unverified">unverified</option>
                        <option value="identity_verified">identity_verified</option>
                        <option value="master_craftsperson">master_craftsperson</option>
                        <option value="state_awardee">state_awardee</option>
                        <option value="national_awardee">national_awardee</option>
                        <option value="shilp_guru">shilp_guru</option>
                      </select>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor={`gi-${artisan.id}`} className={styles.label}>
                        GI status
                      </label>
                      <select
                        id={`gi-${artisan.id}`}
                        className={styles.select}
                        value={draft.giAuthorizationStatus}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [artisan.id]: {
                              ...draft,
                              giAuthorizationStatus: e.target.value as GiAuthorizationStatus,
                            },
                          }))
                        }
                      >
                        <option value="none">none</option>
                        <option value="submitted_for_review">submitted_for_review</option>
                        <option value="gi_authorized_user">gi_authorized_user</option>
                        <option value="revoked">revoked</option>
                      </select>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor={`note-${artisan.id}`} className={styles.label}>
                        Review note
                      </label>
                      <input
                        id={`note-${artisan.id}`}
                        type="text"
                        className={styles.input}
                        value={draft.approvalNote}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [artisan.id]: {
                              ...draft,
                              approvalNote: e.target.value,
                            },
                          }))
                        }
                        placeholder="Decision rationale..."
                      />
                    </div>

                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={submittingId !== null}
                      onClick={() => setConfirmingId(artisan.id)}
                    >
                      Review &amp; Save
                    </button>
                  </div>

                  {isConfirming && (
                    <div className={styles.confirmBox} role="region" aria-label="Confirm verification decision">
                      <p>
                        Confirm updating <strong>{artisan.shopName}</strong> to{' '}
                        <strong>{draft.approvalStatus}</strong> ({draft.verificationTier}, GI:{' '}
                        {draft.giAuthorizationStatus})?
                      </p>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={submittingId === artisan.id}
                          onClick={() => void handleSubmitDecision(artisan)}
                        >
                          {submittingId === artisan.id
                            ? 'Saving...'
                            : 'Confirm Verification Decision'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={submittingId === artisan.id}
                          onClick={() => setConfirmingId(null)}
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
        </section>
      )}
    </div>
  );
}
