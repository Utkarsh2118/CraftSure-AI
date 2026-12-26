'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Users, Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api, type StoreMemberDto } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import styles from '../storeDashboard.module.css';

export default function StoreMembersPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;
  const isOwner = activeStore?.memberRole === 'owner';
  const canView = isOwner || activeStore?.memberRole === 'manager';

  const [members, setMembers] = useState<StoreMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [userIdInput, setUserIdInput] = useState('');
  const [newRole, setNewRole] = useState<'manager' | 'staff'>('staff');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  const loadMembers = useCallback(async (storeId: string, activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getStoreMembers(storeId, activeToken);
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store members.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !activeStore || !canView) {
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadMembers(activeStore.storeId, token);
    });
    return () => {
      active = false;
    };
  }, [token, activeStore, canView, loadMembers]);

  if (!activeStore) return null;

  if (!canView) {
    return (
      <ErrorMessage
        title="Member Directory Restricted"
        message="Only store owners and managers can view store team memberships."
      />
    );
  }

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !isOwner || submitting) return;
    setFeedback(null);
    if (!userIdInput.trim()) {
      setFeedback({ message: 'User UUID is required.', isError: true });
      return;
    }
    setSubmitting(true);
    try {
      await api.addStoreMember(
        activeStore.storeId,
        { userId: userIdInput.trim(), memberRole: newRole },
        token,
      );
      setUserIdInput('');
      setFeedback({ message: `Added ${newRole} membership.` });
      await loadMembers(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to add store member.',
        isError: true,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (memberId: string) => {
    if (!token || !isOwner || busyId) return;
    setBusyId(memberId);
    setFeedback(null);
    try {
      await api.updateStoreMember(
        activeStore.storeId,
        memberId,
        { status: 'revoked' },
        token,
      );
      setFeedback({ message: 'Member access revoked.' });
      await loadMembers(activeStore.storeId, token);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to update store member.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="36px" width="240px" />
        <Skeleton height="220px" />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorMessage
        title="Members Unavailable"
        message={error}
        onRetry={() => token && void loadMembers(activeStore.storeId, token)}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Team Governance</p>
        <h1 className={styles.title}>
          <Users size={24} aria-hidden={true} /> Store Members
        </h1>
        <p className={styles.subtitle}>
          Store membership roles apply only to <strong>{activeStore.name}</strong> and never modify
          global account roles. A store must retain at least one active owner.
        </p>
      </header>

      {feedback && (
        <div
          className={feedback.isError ? styles.feedbackError : styles.feedbackSuccess}
          role="status"
        >
          {feedback.message}
        </div>
      )}

      {isOwner && (
        <section className={styles.panel} aria-label="Add Store Member">
          <h2 className={styles.panelTitle}>Add Store Member</h2>
          <form onSubmit={(e) => void handleAddMember(e)} className={styles.page}>
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label htmlFor="member-user-id" className={styles.label}>
                  User UUID
                </label>
                <input
                  id="member-user-id"
                  className={styles.input}
                  value={userIdInput}
                  onChange={(e) => setUserIdInput(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="member-role" className={styles.label}>
                  Store Role
                </label>
                <select
                  id="member-role"
                  className={styles.select}
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'manager' | 'staff')}
                >
                  <option value="staff">Staff</option>
                  <option value="manager">Manager</option>
                </select>
              </div>
            </div>
            <div>
              <Button
                type="submit"
                isLoading={submitting}
                leftIcon={<Plus size={16} aria-hidden={true} />}
              >
                Add Member
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className={styles.panel} aria-label="Member Directory">
        <h2 className={styles.panelTitle}>Members ({members.length})</h2>
        <ul className={styles.list}>
          {members.map((m) => (
            <li key={m.id} className={styles.cardRow}>
              <div className={styles.rowMain}>
                <span className={styles.rowTitle}>{m.displayName ?? m.userId}</span>
                <span className={styles.rowMeta}>
                  Role: <strong>{m.memberRole}</strong> &bull; Status: {m.status}
                </span>
              </div>
              <div className={styles.rowActions}>
                <Badge variant="status">{m.memberRole}</Badge>
                {isOwner && m.status === 'active' && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    isLoading={busyId === m.id}
                    onClick={() => void handleRevoke(m.id)}
                  >
                    Revoke Access
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
