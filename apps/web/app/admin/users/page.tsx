'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiClientError,
  type AdminUserDto,
} from '@/lib/api/client';
import type { UserRole } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from '../adminModules.module.css';

const ROLE_OPTIONS: Array<{ value: UserRole | 'all'; label: string }> = [
  { value: 'all', label: 'All roles' },
  { value: 'buyer', label: 'Buyer' },
  { value: 'artisan', label: 'Artisan' },
  { value: 'store_admin', label: 'Store Admin' },
  { value: 'platform_admin', label: 'Platform Admin' },
];

const ASSIGNABLE_ROLES: UserRole[] = [
  'buyer',
  'artisan',
  'store_admin',
  'platform_admin',
];

const PAGE_SIZE = 20;

export default function AdminUsersPage() {
  const { profile, token } = useAuth();
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, UserRole>>({});
  const [pendingConfirm, setPendingConfirm] = useState<{
    user: AdminUserDto;
    targetRole: UserRole;
  } | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadUsers = useCallback(async () => {
    if (!token || profile?.role !== 'platform_admin') {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await api.getAdminUsers(token, {
        page,
        pageSize: PAGE_SIZE,
        role: roleFilter,
        ...(appliedQuery ? { q: appliedQuery } : {}),
      });
      setUsers(response.items);
      setTotal(response.total);
      setSelectedRoles((prev) => {
        const next: Record<string, UserRole> = { ...prev };
        for (const item of response.items) {
          if (!next[item.id]) {
            next[item.id] = item.role;
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, [token, profile?.role, page, roleFilter, appliedQuery]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadUsers();
    });
    return () => {
      active = false;
    };
  }, [loadUsers]);

  if (profile?.role !== 'platform_admin') {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleConfirmRoleChange = async () => {
    if (!token || !pendingConfirm || submittingId) {
      return;
    }
    const { user, targetRole } = pendingConfirm;
    setSubmittingId(user.id);
    setFeedback(null);
    try {
      const updated = await api.updateAdminUserRole(user.id, targetRole, token);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSelectedRoles((prev) => ({ ...prev, [updated.id]: updated.role }));
      setPendingConfirm(null);
      setFeedback({
        type: 'success',
        message: `Updated ${updated.displayName} (${updated.email}) to ${updated.role}.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Failed to update user role.';
      setFeedback({ type: 'error', message });
      setPendingConfirm(null);
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Platform Administration</p>
        <h1 className={styles.title}>User &amp; Role Management</h1>
        <p className={styles.subtitle}>
          Inspect platform accounts and manage global roles. Self-demotion and removing the
          last active Platform Admin are blocked by server policy.
        </p>
      </header>

      <section className={styles.panel} aria-label="User filters">
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor="user-search" className={styles.label}>
              Search email or name
            </label>
            <input
              id="user-search"
              type="search"
              className={styles.input}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search users..."
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="user-role-filter" className={styles.label}>
              Filter by role
            </label>
            <select
              id="user-role-filter"
              className={styles.select}
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as UserRole | 'all');
                setPage(1);
              }}
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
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
          Loading platform users...
        </div>
      ) : error ? (
        <div className={styles.panel} role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadUsers()}>
            Retry
          </button>
        </div>
      ) : users.length === 0 ? (
        <div className={styles.panel}>No users match the current filter.</div>
      ) : (
        <section className={styles.panel} aria-label="Platform users list">
          <h2 className={styles.panelTitle}>Users ({total})</h2>
          <div className={styles.list}>
            {users.map((user) => {
              const chosenRole = selectedRoles[user.id] ?? user.role;
              const isSelf = user.id === profile.id;
              const isConfirming = pendingConfirm?.user.id === user.id;
              return (
                <article key={user.id} className={styles.cardRow}>
                  <div className={styles.rowHeader}>
                    <div className={styles.rowMain}>
                      <h3 className={styles.rowTitle}>{user.displayName}</h3>
                      <p className={styles.rowMeta}>
                        {user.email} · Current role: <strong>{user.role}</strong>
                        {isSelf ? ' (You)' : ''}
                      </p>
                      <p className={styles.rowMeta}>
                        Email verified: {user.emailVerified ? 'Yes' : 'No'} · Phone verified:{' '}
                        {user.phoneVerified ? 'Yes' : 'No'}
                      </p>
                    </div>
                    <div className={styles.rowActions}>
                      <label htmlFor={`role-select-${user.id}`} className={styles.label}>
                        Target role
                      </label>
                      <select
                        id={`role-select-${user.id}`}
                        className={styles.select}
                        value={chosenRole}
                        disabled={submittingId === user.id}
                        onChange={(e) =>
                          setSelectedRoles((prev) => ({
                            ...prev,
                            [user.id]: e.target.value as UserRole,
                          }))
                        }
                      >
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={chosenRole === user.role || submittingId !== null}
                        onClick={() =>
                          setPendingConfirm({ user, targetRole: chosenRole })
                        }
                      >
                        Change Role
                      </button>
                    </div>
                  </div>
                  {isSelf && (
                    <p className={styles.rowMeta}>
                      Self-demotion from Platform Admin is prohibited.
                    </p>
                  )}
                  {isConfirming && (
                    <div className={styles.confirmBox} role="region" aria-label="Confirm role update">
                      <p>
                        Confirm changing <strong>{user.email}</strong> from{' '}
                        <strong>{user.role}</strong> to{' '}
                        <strong>{pendingConfirm.targetRole}</strong>?
                      </p>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={submittingId === user.id}
                          onClick={() => void handleConfirmRoleChange()}
                        >
                          {submittingId === user.id ? 'Updating...' : 'Confirm Role Change'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={submittingId === user.id}
                          onClick={() => setPendingConfirm(null)}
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
