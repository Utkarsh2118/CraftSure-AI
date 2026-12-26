'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminSystemStatusDto,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

export default function AdminSettingsPage() {
  const { profile, token } = useAuth();
  const [status, setStatus] = useState<AdminSystemStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'ai-sync' | 'reconcile' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadStatus = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAdminSystemStatus(token);
      setStatus(result);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load system status.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStatus();
    });
    return () => {
      active = false;
    };
  }, [loadStatus]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const handleConfirmAction = async () => {
    if (!token || !pendingAction || submitting) {
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      if (pendingAction === 'ai-sync') {
        await api.syncAiProducts(token);
        setFeedback({
          type: 'success',
          message: 'AI product vector index sync completed.',
        });
      } else {
        const result = await api.reconcileExpiredAdminOrders(token, 30);
        setFeedback({
          type: 'success',
          message: `Expired orders reconciled (${result.releasedOrderIds.length} released).`,
        });
      }
      setPendingAction(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Operational action failed.',
      });
      setPendingAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>System Status &amp; Settings</h1>
        <p className={styles.subtitle}>
          Inspect platform integration readiness and run authorized maintenance jobs. Secret
          values and credentials are never exposed.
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
          Loading system configuration status...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadStatus()}>
            Retry
          </button>
        </div>
      ) : status ? (
        <>
          <section className={styles.panel} aria-label="Integration readiness">
            <h2 className={styles.panelTitle}>
              Runtime Environment: {status.environment}
            </h2>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>AI Service</span>
                <span className={styles.kpiValue}>
                  {status.aiServiceConfigured ? 'Configured' : 'Not configured'}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Razorpay Gateway</span>
                <span className={styles.kpiValue}>
                  {status.razorpayConfigured ? 'Configured' : 'Not configured'}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Razorpay Webhook</span>
                <span className={styles.kpiValue}>
                  {status.razorpayWebhookConfigured ? 'Configured' : 'Not configured'}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Supabase Auth</span>
                <span className={styles.kpiValue}>
                  {status.supabaseConfigured ? 'Configured' : 'Not configured'}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Email OTP</span>
                <span className={styles.kpiValue}>
                  {status.emailOtpConfigured ? 'Configured' : 'Not configured'}
                </span>
              </div>
            </div>
          </section>

          <section className={styles.panel} aria-label="Platform maintenance actions">
            <h2 className={styles.panelTitle}>Maintenance Operations</h2>
            <div className={styles.rowActions}>
              <button
                type="button"
                className="btn-secondary"
                disabled={submitting}
                onClick={() => setPendingAction('ai-sync')}
              >
                Sync AI Product Index
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={submitting}
                onClick={() => setPendingAction('reconcile')}
              >
                Reconcile Expired Orders
              </button>
            </div>

            {pendingAction && (
              <div className={styles.confirmBox} role="region" aria-label="Confirm maintenance operation">
                <p>
                  Confirm executing{' '}
                  <strong>
                    {pendingAction === 'ai-sync'
                      ? 'AI Product Index Sync'
                      : 'Expired Order Reconciliation'}
                  </strong>
                  ?
                </p>
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={submitting}
                    onClick={() => void handleConfirmAction()}
                  >
                    {submitting ? 'Running...' : 'Confirm Operation'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={submitting}
                    onClick={() => setPendingAction(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
