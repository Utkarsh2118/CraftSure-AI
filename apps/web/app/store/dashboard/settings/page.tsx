'use client';

import { useState, type FormEvent } from 'react';
import { Settings } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useStoreStudio } from '@/components/dashboard/StoreShell';
import { api } from '@/lib/api/client';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import styles from '../storeDashboard.module.css';

export default function StoreSettingsPage() {
  const { token } = useAuth();
  const studio = useStoreStudio();
  const activeStore = studio?.activeStore ?? null;
  const isOwner = activeStore?.memberRole === 'owner';

  const [name, setName] = useState(activeStore?.name ?? '');
  const [description, setDescription] = useState(activeStore?.description ?? '');
  const [locationCity, setLocationCity] = useState(activeStore?.locationCity ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  if (!activeStore) return null;

  if (!isOwner) {
    return (
      <ErrorMessage
        title="Settings Restricted"
        message="Only store owners can modify store operational settings."
      />
    );
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || saving) return;
    setFeedback(null);

    if (name.trim().length < 2) {
      setFeedback({ message: 'Store name must be at least 2 characters.', isError: true });
      return;
    }
    if (locationCity.trim().length < 2) {
      setFeedback({ message: 'City must be at least 2 characters.', isError: true });
      return;
    }

    setSaving(true);
    try {
      await api.updateStoreSettings(
        activeStore.storeId,
        {
          name: name.trim(),
          description: description.trim(),
          locationCity: locationCity.trim(),
        },
        token,
      );
      setFeedback({ message: 'Store settings updated successfully.' });
      await studio?.refreshStores();
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to update store settings.',
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Store Configuration</p>
        <h1 className={styles.title}>
          <Settings size={24} aria-hidden={true} /> Store Settings
        </h1>
        <p className={styles.subtitle}>
          Slug (<code>{activeStore.slug}</code>) and approval status (<Badge variant="status">{activeStore.status}</Badge>) are read-only.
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

      <section className={styles.panel} aria-label="Edit Store Profile">
        <form onSubmit={(e) => void handleSave(e)} className={styles.page}>
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="store-settings-name" className={styles.label}>
                Store Name
              </label>
              <input
                id="store-settings-name"
                className={styles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="store-settings-city" className={styles.label}>
                City
              </label>
              <input
                id="store-settings-city"
                className={styles.input}
                value={locationCity}
                onChange={(e) => setLocationCity(e.target.value)}
                required
              />
            </div>
          </div>
          <div className={styles.field}>
            <label htmlFor="store-settings-desc" className={styles.label}>
              Description
            </label>
            <textarea
              id="store-settings-desc"
              className={styles.textarea}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <Button type="submit" isLoading={saving}>
              Save Store Settings
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
