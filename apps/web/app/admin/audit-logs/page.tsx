'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminAuditLogEntry,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

const PAGE_SIZE = 20;

const KNOWN_ENTITIES = [
  'all',
  'user',
  'artisan_profile',
  'product',
  'order',
  'provenance_certificate',
  'store_application',
  'store',
] as const;

function formatStateSummary(value: unknown): string {
  if (value === null || value === undefined) {
    return 'none';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return 'unavailable';
  }
}

export default function AdminAuditLogsPage() {
  const { profile, token } = useAuth();
  const [logs, setLogs] = useState<AdminAuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await api.getAdminAuditLogs(token, {
        page,
        pageSize: PAGE_SIZE,
        entity: entityFilter,
        ...(appliedQuery ? { q: appliedQuery } : {}),
      });
      setLogs(response.items);
      setTotal(response.total);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load audit logs.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, page, entityFilter, appliedQuery]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadLogs();
    });
    return () => {
      active = false;
    };
  }, [loadLogs]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>Immutable Audit Logs</h1>
        <p className={styles.subtitle}>
          Read-only compliance record of privileged platform actions, role changes, store
          approvals, and provenance operations. Audit entries cannot be edited or deleted.
        </p>
      </header>

      <section className={styles.panel} aria-label="Audit log filters">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="audit-search" className={styles.label}>
              Search action, entity, or target ID
            </label>
            <input
              id="audit-search"
              type="search"
              className={styles.input}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Filter audit entries..."
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="audit-entity-filter" className={styles.label}>
              Target entity
            </label>
            <select
              id="audit-entity-filter"
              className={styles.select}
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setPage(1);
              }}
            >
              {KNOWN_ENTITIES.map((entity) => (
                <option key={entity} value={entity}>
                  {entity === 'all' ? 'All entities' : entity}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setAppliedQuery(searchInput.trim());
              setPage(1);
            }}
          >
            Apply Search
          </button>
        </div>
      </section>

      {loading ? (
        <div className={styles.panel} role="status" aria-live="polite">
          Loading audit logs...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadLogs()}>
            Retry
          </button>
        </div>
      ) : logs.length === 0 ? (
        <div className={styles.panel}>No audit log entries match the current filter.</div>
      ) : (
        <section className={styles.panel} aria-label="Audit log entries">
          <h2 className={styles.panelTitle}>Entries ({total})</h2>
          <div className={styles.list}>
            {logs.map((entry) => (
              <article key={entry.id} className={styles.cardRow}>
                <div className={styles.rowMain}>
                  <h3 className={styles.rowTitle}>
                    {entry.action} — {entry.targetEntity} ({entry.targetId})
                  </h3>
                  <p className={styles.rowMeta}>
                    Actor: {entry.actorId} · Timestamp: {entry.timestamp}
                  </p>
                  <p className={styles.rowMeta}>
                    Previous: {formatStateSummary(entry.previousState)}
                  </p>
                  <p className={styles.rowMeta}>
                    New: {formatStateSummary(entry.newState)}
                  </p>
                </div>
              </article>
            ))}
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
