'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminStoreApplicationDto,
  type AdminStoreDto,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

const PAGE_SIZE = 20;

export default function AdminStoresPage() {
  const { profile, token } = useAuth();
  const [applications, setApplications] = useState<AdminStoreApplicationDto[]>([]);
  const [stores, setStores] = useState<AdminStoreDto[]>([]);
  const [storeTotal, setStoreTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<AdminStoreDto['status'] | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [statusReasons, setStatusReasons] = useState<Record<string, string>>({});
  const [pendingAppDecision, setPendingAppDecision] = useState<{
    app: AdminStoreApplicationDto;
    decision: 'approve' | 'reject' | 'changes_requested';
  } | null>(null);
  const [pendingStoreStatus, setPendingStoreStatus] = useState<{
    store: AdminStoreDto;
    status: 'approved' | 'suspended' | 'archived';
  } | null>(null);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [appsResult, storesResult] = await Promise.all([
        api.getAdminStoreApplications(token),
        api.getAdminStores(token, { page, pageSize: PAGE_SIZE, status: statusFilter }),
      ]);
      setApplications(appsResult);
      setStores(storesResult.items);
      setStoreTotal(storesResult.total);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load stores and applications.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, page, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(storeTotal / PAGE_SIZE));

  const handleConfirmAppDecision = async () => {
    if (!token || !pendingAppDecision || submittingKey) {
      return;
    }
    const { app, decision } = pendingAppDecision;
    const note = reviewNotes[app.id]?.trim();
    setSubmittingKey(`app:${app.id}`);
    setFeedback(null);
    try {
      await api.decideAdminStoreApplication(
        app.id,
        { decision, ...(note ? { reviewNote: note } : {}) },
        token,
      );
      setPendingAppDecision(null);
      await loadData();
      setFeedback({
        type: 'success',
        message: `Store application "${app.proposedName}" marked as ${decision}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to process store application.',
      });
      setPendingAppDecision(null);
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleConfirmStoreStatus = async () => {
    if (!token || !pendingStoreStatus || submittingKey) {
      return;
    }
    const { store, status } = pendingStoreStatus;
    const reason = statusReasons[store.id]?.trim();
    setSubmittingKey(`store:${store.id}`);
    setFeedback(null);
    try {
      const updated = await api.updateAdminStoreStatus(
        store.id,
        { status, ...(reason ? { reason } : {}) },
        token,
      );
      setStores((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setPendingStoreStatus(null);
      setFeedback({
        type: 'success',
        message: `Store "${updated.name}" status updated to ${updated.status}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to update store status.',
      });
      setPendingStoreStatus(null);
    } finally {
      setSubmittingKey(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Stores &amp; Applications</h1>
        <p className={styles.subtitle}>
          Review store onboarding applications and manage operational store lifecycle
          statuses across the marketplace.
        </p>
      </header>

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
          Loading stores and applications...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadData()}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className={styles.panel} aria-label="Store onboarding applications">
            <h2 className={styles.panelTitle}>
              Store Applications ({applications.length})
            </h2>
            {applications.length === 0 ? (
              <p>No store applications found.</p>
            ) : (
              <div className={styles.list}>
                {applications.map((app) => {
                  const isConfirming = pendingAppDecision?.app.id === app.id;
                  return (
                    <article key={app.id} className={styles.cardRow}>
                      <div className={styles.rowMain}>
                        <h3 className={styles.rowTitle}>
                          {app.proposedName} ({app.proposedSlug})
                        </h3>
                        <p className={styles.rowMeta}>
                          {app.locationCity}, {app.locationState} · Status:{' '}
                          <strong>{app.status}</strong>
                        </p>
                        <p className={styles.rowMeta}>{app.description}</p>
                      </div>
                      {app.status === 'pending' || app.status === 'changes_requested' ? (
                        <div className={styles.toolbar}>
                          <div className={styles.field}>
                            <label htmlFor={`app-note-${app.id}`} className={styles.label}>
                              Review note
                            </label>
                            <input
                              id={`app-note-${app.id}`}
                              type="text"
                              className={styles.input}
                              value={reviewNotes[app.id] ?? ''}
                              onChange={(e) =>
                                setReviewNotes((prev) => ({
                                  ...prev,
                                  [app.id]: e.target.value,
                                }))
                              }
                              placeholder="Optional note..."
                            />
                          </div>
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={submittingKey !== null}
                            onClick={() =>
                              setPendingAppDecision({ app, decision: 'approve' })
                            }
                          >
                            Approve Store
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={submittingKey !== null}
                            onClick={() =>
                              setPendingAppDecision({
                                app,
                                decision: 'changes_requested',
                              })
                            }
                          >
                            Request Changes
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={submittingKey !== null}
                            onClick={() =>
                              setPendingAppDecision({ app, decision: 'reject' })
                            }
                          >
                            Reject
                          </button>
                        </div>
                      ) : null}

                      {isConfirming && (
                        <div className={styles.confirmBox} role="region" aria-label="Confirm application decision">
                          <p>
                            Confirm decision <strong>{pendingAppDecision.decision}</strong> for{' '}
                            <strong>{app.proposedName}</strong>?
                          </p>
                          <div className={styles.rowActions}>
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={submittingKey === `app:${app.id}`}
                              onClick={() => void handleConfirmAppDecision()}
                            >
                              {submittingKey === `app:${app.id}`
                                ? 'Processing...'
                                : 'Confirm Application Decision'}
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={submittingKey === `app:${app.id}`}
                              onClick={() => setPendingAppDecision(null)}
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
            )}
          </section>

          <section className={styles.panel} aria-label="Registered stores directory">
            <div className={styles.toolbar}>
              <h2 className={styles.panelTitle}>Registered Stores ({storeTotal})</h2>
              <div className={styles.field}>
                <label htmlFor="store-status-filter" className={styles.label}>
                  Filter by status
                </label>
                <select
                  id="store-status-filter"
                  className={styles.select}
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as AdminStoreDto['status'] | 'all');
                    setPage(1);
                  }}
                >
                  <option value="all">All statuses</option>
                  <option value="pending">pending</option>
                  <option value="changes_requested">changes_requested</option>
                  <option value="approved">approved</option>
                  <option value="suspended">suspended</option>
                  <option value="rejected">rejected</option>
                  <option value="archived">archived</option>
                </select>
              </div>
            </div>

            {stores.length === 0 ? (
              <p>No stores match the selected status.</p>
            ) : (
              <>
                <div className={styles.list}>
                  {stores.map((store) => {
                    const isConfirming = pendingStoreStatus?.store.id === store.id;
                    return (
                      <article key={store.id} className={styles.cardRow}>
                        <div className={styles.rowMain}>
                          <h3 className={styles.rowTitle}>
                            {store.name} ({store.slug})
                          </h3>
                          <p className={styles.rowMeta}>
                            {store.locationCity}, {store.locationState} · Status:{' '}
                            <strong>{store.status}</strong> · Active members:{' '}
                            {store.activeMemberCount}
                          </p>
                        </div>

                        <div className={styles.toolbar}>
                          <div className={styles.field}>
                            <label htmlFor={`store-reason-${store.id}`} className={styles.label}>
                              Status reason
                            </label>
                            <input
                              id={`store-reason-${store.id}`}
                              type="text"
                              className={styles.input}
                              value={statusReasons[store.id] ?? ''}
                              onChange={(e) =>
                                setStatusReasons((prev) => ({
                                  ...prev,
                                  [store.id]: e.target.value,
                                }))
                              }
                              placeholder="Reason for status change..."
                            />
                          </div>
                          {store.status !== 'approved' && (
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={submittingKey !== null}
                              onClick={() =>
                                setPendingStoreStatus({ store, status: 'approved' })
                              }
                            >
                              Approve / Reactivate
                            </button>
                          )}
                          {store.status !== 'suspended' && (
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={submittingKey !== null}
                              onClick={() =>
                                setPendingStoreStatus({ store, status: 'suspended' })
                              }
                            >
                              Suspend Store
                            </button>
                          )}
                          {store.status !== 'archived' && (
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={submittingKey !== null}
                              onClick={() =>
                                setPendingStoreStatus({ store, status: 'archived' })
                              }
                            >
                              Archive
                            </button>
                          )}
                        </div>

                        {isConfirming && (
                          <div className={styles.confirmBox} role="region" aria-label="Confirm store status change">
                            <p>
                              Confirm changing store <strong>{store.name}</strong> to{' '}
                              <strong>{pendingStoreStatus.status}</strong>?
                            </p>
                            <div className={styles.rowActions}>
                              <button
                                type="button"
                                className="btn-primary"
                                disabled={submittingKey === `store:${store.id}`}
                                onClick={() => void handleConfirmStoreStatus()}
                              >
                                {submittingKey === `store:${store.id}`
                                  ? 'Updating...'
                                  : 'Confirm Store Status'}
                              </button>
                              <button
                                type="button"
                                className="btn-secondary"
                                disabled={submittingKey === `store:${store.id}`}
                                onClick={() => setPendingStoreStatus(null)}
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
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
