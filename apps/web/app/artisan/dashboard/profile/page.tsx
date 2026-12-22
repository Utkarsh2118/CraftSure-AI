'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { User, Lock } from 'lucide-react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';
import { useArtisanStudio } from '@/components/dashboard/ArtisanShell';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Badge } from '@/components/ui/Badge/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import styles from './page.module.css';

export default function ArtisanProfilePage() {
  const studio = useArtisanStudio();
  const { token, refreshProfile } = useAuth();

  const [fetchedProfile, setFetchedProfile] = useState<ArtisanProfile | null>(null);
  const [loading, setLoading] = useState(!studio?.artisanProfile);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeProfile = studio?.artisanProfile ?? fetchedProfile;

  const [bio, setBio] = useState('');
  const [clusterOrVillage, setClusterOrVillage] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [craftSpecializationsInput, setCraftSpecializationsInput] = useState('');
  const [initializedForId, setInitializedForId] = useState<string | null>(null);

  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (studio?.artisanProfile) {
      setLoading(false);
      return;
    }
    if (!token) return;

    let active = true;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.getMyArtisanProfile(token);
        if (!active) return;
        setFetchedProfile(res);
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load artisan profile.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [studio?.artisanProfile, token]);

  useEffect(() => {
    if (!activeProfile || initializedForId === activeProfile.id) return;
    setBio(activeProfile.bio ?? '');
    setClusterOrVillage(activeProfile.clusterOrVillage ?? '');
    setLocationCity(activeProfile.location.city ?? '');
    setCraftSpecializationsInput(activeProfile.craftSpecializations.join(', '));
    setInitializedForId(activeProfile.id);
    setIsDirty(false);
  }, [activeProfile, initializedForId]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaveError(null);
    setSaveSuccess(null);

    const trimmedCity = locationCity.trim();
    const trimmedBio = bio.trim();
    const trimmedCluster = clusterOrVillage.trim();
    const parsedSpecs = craftSpecializationsInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    if (trimmedCity.length < 2) {
      setSaveError('City must be at least 2 characters.');
      return;
    }
    if (trimmedBio.length > 2000) {
      setSaveError('Bio must be 2000 characters or fewer.');
      return;
    }
    if (parsedSpecs.length === 0 || parsedSpecs.length > 10) {
      setSaveError('Provide between 1 and 10 craft specializations (each at least 2 characters).');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await api.updateMyArtisanProfile(
        {
          bio: trimmedBio,
          clusterOrVillage: trimmedCluster ? trimmedCluster : null,
          locationCity: trimmedCity,
          craftSpecializations: parsedSpecs,
        },
        token,
      );
      setFetchedProfile(updated);
      setIsDirty(false);
      setSaveSuccess('Workshop profile updated successfully.');
      if (studio?.refreshStudioProfile) {
        await studio.refreshStudioProfile();
      } else {
        await refreshProfile();
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update workshop profile.');
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="120px" />
        <Skeleton height="280px" />
      </div>
    );
  }

  if (loadError || !activeProfile) {
    return (
      <ErrorMessage
        title="Profile Unavailable"
        message={loadError ?? 'No artisan workshop profile found for this account.'}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Workshop Identity</p>
          <h1 className={styles.title}>
            <User size={24} aria-hidden={true} /> Artisan Profile
          </h1>
          <p className={styles.subtitle}>
            Update your public workshop story and location details. Statutory verification fields
            are locked and managed by platform administrators.
          </p>
        </div>
        {isDirty && <Badge variant="category">Unsaved changes</Badge>}
      </header>

      <div className={styles.grid}>
        <section className={styles.card} aria-label="Editable Workshop Details">
          <h2 className={styles.cardTitle}>Public Workshop Details</h2>

          {saveSuccess && (
            <div role="status" className={styles.successBanner}>
              {saveSuccess}
            </div>
          )}
          {saveError && (
            <div role="alert" className={styles.errorBanner}>
              {saveError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className={styles.form}>
            <div className={styles.fieldGroup}>
              <label htmlFor="profile-bio" className={styles.label}>
                Workshop Bio
              </label>
              <textarea
                id="profile-bio"
                rows={4}
                maxLength={2000}
                value={bio}
                onChange={(e) => {
                  setBio(e.target.value);
                  setIsDirty(true);
                }}
                placeholder="Share your craft heritage, techniques, and workshop story..."
                className={styles.textarea}
              />
            </div>

            <Input
              id="profile-city"
              label="City"
              required
              value={locationCity}
              onChange={(e) => {
                setLocationCity(e.target.value);
                setIsDirty(true);
              }}
              placeholder="e.g. Varanasi"
            />

            <Input
              id="profile-cluster"
              label="Cluster or Village"
              value={clusterOrVillage}
              onChange={(e) => {
                setClusterOrVillage(e.target.value);
                setIsDirty(true);
              }}
              placeholder="e.g. Madanpura Weavers Colony"
            />

            <Input
              id="profile-specializations"
              label="Craft Specializations (comma-separated)"
              required
              value={craftSpecializationsInput}
              onChange={(e) => {
                setCraftSpecializationsInput(e.target.value);
                setIsDirty(true);
              }}
              hint="Up to 10 specializations, e.g. banarasi-silk, zari-zardozi"
            />

            <div className={styles.formActions}>
              <Button type="submit" isLoading={isSaving} disabled={isSaving}>
                {isSaving ? 'Saving...' : 'Save Profile Changes'}
              </Button>
            </div>
          </form>
        </section>

        <section className={styles.card} aria-label="Protected Statutory Credentials">
          <h2 className={styles.cardTitle}>
            <Lock size={17} aria-hidden={true} /> Protected Statutory Fields
          </h2>
          <p className={styles.helperText}>
            These fields are read-only and can only be updated through administrative verification.
          </p>
          <dl className={styles.readonlyList}>
            <div className={styles.readonlyRow}>
              <dt>Shop Name</dt>
              <dd>{activeProfile.shopName}</dd>
            </div>
            <div className={styles.readonlyRow}>
              <dt>Approval Status</dt>
              <dd>{activeProfile.approvalStatus}</dd>
            </div>
            <div className={styles.readonlyRow}>
              <dt>Verification Tier</dt>
              <dd>{activeProfile.verificationTier.replace(/_/g, ' ')}</dd>
            </div>
            <div className={styles.readonlyRow}>
              <dt>Artisan Pehchan Card</dt>
              <dd>{activeProfile.artisanPehchanCardNumber ?? 'Not submitted'}</dd>
            </div>
            <div className={styles.readonlyRow}>
              <dt>GI Authorization Status</dt>
              <dd>{activeProfile.giAuthorizationStatus.replace(/_/g, ' ')}</dd>
            </div>
            <div className={styles.readonlyRow}>
              <dt>GI Authorized User No.</dt>
              <dd>{activeProfile.giAuthorizedUserNumber ?? 'Not submitted'}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
