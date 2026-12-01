'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Upload,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { DISTRICTS } from '@/lib/data/catalogue';
import { api, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import type { ArtisanProfile } from '@craftsure/shared-types';
import styles from './page.module.css';

export default function ArtisanApplyPage() {
  const router = useRouter();
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();

  const [existingApplication, setExistingApplication] = useState<ArtisanProfile | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [shopName, setShopName] = useState('');
  const [districtSlug, setDistrictSlug] = useState('lucknow');
  const [clusterOrVillage, setClusterOrVillage] = useState('');
  const [craftSpecialization, setCraftSpecialization] = useState('chikankari');
  const [pehchanCard, setPehchanCard] = useState('');
  const [hasGiAuth, setHasGiAuth] = useState(false);
  const [giNumber, setGiNumber] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [registeredProfile, setRegisteredProfile] = useState<ArtisanProfile | null>(null);

  const userRole = profile?.role;
  const isAdmin = userRole === 'store_admin' || userRole === 'platform_admin';
  const needsStatusCheck = !authLoading && !!user && !!token && !isAdmin;
  const isCheckingStatus = authLoading || (needsStatusCheck && checkedToken !== `${token}:${reloadNonce}`);

  const loadApplicationStatus = useCallback(async () => {
    if (!token) {
      return;
    }

    setStatusError(null);
    try {
      const myApp = await api.getMyArtisanProfile(token);
      if (myApp?.approvalStatus === 'approved' && userRole === 'artisan') {
        router.replace('/artisan/dashboard');
        return;
      }
      setExistingApplication(myApp);
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to check your artisan application status with the server.',
      );
    } finally {
      setCheckedToken(`${token}:${reloadNonce}`);
    }
  }, [token, userRole, router, reloadNonce]);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.replace('/auth/sign-in?returnUrl=/artisan/apply');
      return;
    }

    if (!token || isAdmin) {
      return;
    }

    let mounted = true;
    async function fetchStatus(activeToken: string, activeKey: string) {
      try {
        const myApp = await api.getMyArtisanProfile(activeToken);
        if (!mounted) return;
        if (myApp?.approvalStatus === 'approved' && userRole === 'artisan') {
          setCheckedToken(activeKey);
          router.replace('/artisan/dashboard');
          return;
        }
        setStatusError(null);
        setExistingApplication(myApp);
      } catch (err) {
        if (!mounted) return;
        setStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to check your artisan application status with the server.',
        );
      } finally {
        if (mounted) {
          setCheckedToken(activeKey);
        }
      }
    }

    void fetchStatus(token, `${token}:${reloadNonce}`);
    return () => {
      mounted = false;
    };
  }, [authLoading, user, token, isAdmin, userRole, router, reloadNonce]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!user || !token) {
      setErrorMessage('You must be signed in to submit an artisan application.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const created = await api.registerArtisan(
        {
          shopName,
          bio: `Generational artisan workshop practicing ${craftSpecialization} in ${districtSlug}.`,
          districtSlug,
          clusterOrVillage: clusterOrVillage || undefined,
          craftSpecialization,
          artisanPehchanCardNumber: pehchanCard || undefined,
          hasGiAuth,
          giAuthorizedUserNumber: giNumber || undefined,
        },
        token,
      );

      setRegisteredProfile(created);
      setExistingApplication(created);
      setIsSubmitted(true);
      await refreshProfile();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setErrorMessage(
          'An artisan application has already been submitted for this account. Our verification team is currently reviewing your submission.',
        );
        void loadApplicationStatus();
      } else {
        setErrorMessage((err as Error).message || 'Failed to submit artisan application.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading || isCheckingStatus) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem' }}>
              Checking authentication and application status...
            </p>
          </div>
        </main>
      </>
    );
  }

  if (!user) {
    return null;
  }

  const activeProfile = existingApplication ?? registeredProfile;

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <span className={styles.eyebrow}>Artisan Onboarding & Verification</span>
            <h1 className={styles.title}>Apply to Sell on CraftSure AI</h1>
            <p className={styles.subtitle}>
              Connect directly with buyers seeking verified handmade creations from Uttar Pradesh.
              We verify artisan identity, Pehchan cards, and statutory GI rights independently.
            </p>
          </header>

          {profileError || statusError ? (
            <div className={styles.successBox} role="alert">
              <AlertTriangle size={48} style={{ color: '#b91c1c', marginBottom: 'var(--space-4)' }} />
              <h2 className={styles.successTitle}>Unable to Load Application Status</h2>
              <p className={styles.successText}>{profileError || statusError}</p>
              <button
                type="button"
                onClick={() => {
                  void refreshProfile();
                  setReloadNonce((n) => n + 1);
                }}
                className={styles.returnBtn}
              >
                Retry Verification
              </button>
            </div>
          ) : isAdmin ? (
            <div className={styles.successBox}>
              <ShieldCheck size={52} style={{ color: 'var(--color-primary)', marginBottom: 'var(--space-4)' }} />
              <h2 className={styles.successTitle}>Administrator Account Signed In</h2>
              <p className={styles.successText}>
                You are currently signed in as an administrator ({profile?.role.replace('_', ' ')}).
                Artisan onboarding applications are intended for craft workshops. Use the Admin Console
                to review pending artisan submissions.
              </p>
              <Link href="/admin" className={styles.returnBtn}>
                Go to Admin Console <ArrowRight size={16} />
              </Link>
            </div>
          ) : activeProfile?.approvalStatus === 'approved' ? (
            <div className={styles.successBox}>
              <CheckCircle2 size={56} style={{ color: 'var(--color-success)', marginBottom: 'var(--space-4)' }} />
              <h2 className={styles.successTitle}>Workshop Approved</h2>
              <p className={styles.successText}>
                Your workshop <strong>{activeProfile.shopName}</strong> is approved. Proceed to your
                Artisan Studio dashboard.
              </p>
              <Link href="/artisan/dashboard" className={styles.returnBtn}>
                Open Artisan Studio <ArrowRight size={16} />
              </Link>
            </div>
          ) : isSubmitted || activeProfile?.approvalStatus === 'pending' ? (
            <div className={styles.successBox}>
              {isSubmitted ? (
                <CheckCircle2 size={56} style={{ color: 'var(--color-success)', marginBottom: 'var(--space-4)' }} />
              ) : (
                <Clock size={56} style={{ color: '#a8613e', marginBottom: 'var(--space-4)' }} />
              )}
              <h2 className={styles.successTitle}>
                {isSubmitted ? 'Application Submitted for Review' : 'Application Under Review'}
              </h2>
              <p className={styles.successText}>
                Thank you, <strong>{activeProfile?.shopName || shopName}</strong>! Our verification team
                has received your application
                {(activeProfile?.artisanPehchanCardNumber || pehchanCard)
                  ? ` (Pehchan ID: ${activeProfile?.artisanPehchanCardNumber || pehchanCard})`
                  : ''}
                . Your workshop credentials are currently <strong>pending</strong> administrative review
                (duplicate submissions are disabled).
              </p>
              {activeProfile && (
                <div style={{ margin: 'var(--space-3) 0', fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                  Application ID: <code>{activeProfile.id}</code> • Status:{' '}
                  <code>{activeProfile.approvalStatus}</code> • Identity Tier:{' '}
                  <code>{activeProfile.verificationTier}</code> • GI Status:{' '}
                  <code>{activeProfile.giAuthorizationStatus}</code>
                </div>
              )}
              <div className={styles.noticeBox}>
                <ShieldCheck size={20} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                <span>
                  <strong>Separation of Verification:</strong> Store approval, artisan identity tier,
                  and statutory GI authorization are reviewed independently by platform administrators.
                </span>
              </div>
              <Link href="/browse" className={styles.returnBtn}>
                Return to Regional Catalogue <ArrowRight size={16} />
              </Link>
            </div>
          ) : activeProfile?.approvalStatus === 'rejected' || activeProfile?.approvalStatus === 'suspended' ? (
            <div className={styles.successBox} role="status">
              <AlertCircle size={52} style={{ color: '#b91c1c', marginBottom: 'var(--space-4)' }} />
              <h2 className={styles.successTitle}>
                {activeProfile.approvalStatus === 'suspended'
                  ? 'Workshop Account Suspended'
                  : 'Application Not Approved'}
              </h2>
              <p className={styles.successText}>
                Your application for <strong>{activeProfile.shopName}</strong> currently has status{' '}
                <strong>{activeProfile.approvalStatus}</strong>.
              </p>
              {activeProfile.approvalNote && (
                <div
                  style={{
                    margin: '16px 0',
                    padding: '12px 16px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: 10,
                    color: '#7f1d1d',
                    fontSize: '0.92rem',
                  }}
                >
                  <strong>Reviewer Note:</strong> {activeProfile.approvalNote}
                </div>
              )}
              <div className={styles.noticeBox}>
                <ShieldCheck size={20} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                <span>
                  <strong>Next Steps:</strong> Review the verification feedback above, prepare updated
                  Ministry of Textiles Pehchan ID or GI Authorized User documentation, and contact
                  CraftSure AI Artisan Onboarding Support with your Application ID{' '}
                  <code>{activeProfile.id}</code> to request a re-audit.
                </span>
              </div>
              <Link href="/browse" className={styles.returnBtn}>
                Browse Crafts While Awaiting Re-Audit <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className={styles.form}>
              {errorMessage && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '12px 16px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: 8,
                    color: '#b91c1c',
                    marginBottom: 16,
                  }}
                >
                  <AlertCircle size={18} />
                  <span>{errorMessage}</span>
                </div>
              )}
              <section className={styles.formSection}>
                <h2 className={styles.sectionHeading}>1. Workshop & Craft Information</h2>
                <div className={styles.fieldGroup}>
                  <label htmlFor="shopName" className={styles.label}>
                    Artisan Workshop / Shop Name *
                  </label>
                  <input
                    id="shopName"
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="e.g. Awadh Heritage Weavers Guild"
                    className={styles.input}
                  />
                </div>

                <div className={styles.fieldGrid}>
                  <div className={styles.fieldGroup}>
                    <label htmlFor="district" className={styles.label}>
                      Home UP District *
                    </label>
                    <select
                      id="district"
                      value={districtSlug}
                      onChange={(e) => setDistrictSlug(e.target.value)}
                      className={styles.select}
                    >
                      {DISTRICTS.map((d) => (
                        <option key={d.slug} value={d.slug}>
                          {d.name} ({d.division.replace(' Division', '')})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label htmlFor="cluster" className={styles.label}>
                      Artisan Cluster or Village
                    </label>
                    <input
                      id="cluster"
                      type="text"
                      value={clusterOrVillage}
                      onChange={(e) => setClusterOrVillage(e.target.value)}
                      placeholder="e.g. Madanpura / Chowk"
                      className={styles.input}
                    />
                  </div>
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="craftSpecialization" className={styles.label}>
                    Primary Craft Specialization *
                  </label>
                  <input
                    id="craftSpecialization"
                    type="text"
                    required
                    value={craftSpecialization}
                    onChange={(e) => setCraftSpecialization(e.target.value)}
                    placeholder="e.g. Chikankari / Banarasi Silk / Metal Engraving"
                    className={styles.input}
                  />
                </div>
              </section>

              <section className={styles.formSection}>
                <h2 className={styles.sectionHeading}>2. Official Verification Documents</h2>
                <div className={styles.fieldGroup}>
                  <label htmlFor="pehchanCard" className={styles.label}>
                    Artisan Pehchan Card Number (Ministry of Textiles)
                  </label>
                  <input
                    id="pehchanCard"
                    type="text"
                    value={pehchanCard}
                    onChange={(e) => setPehchanCard(e.target.value)}
                    placeholder="e.g. UP/LKO/12345"
                    className={styles.input}
                  />
                  <span className={styles.helpText}>
                    Enables fast-track verification to <code>identity_verified</code> or <code>master_craftsperson</code> tier.
                  </span>
                </div>

                <div className={styles.giSection}>
                  <div className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      id="hasGiAuth"
                      checked={hasGiAuth}
                      onChange={(e) => setHasGiAuth(e.target.checked)}
                      className={styles.checkbox}
                    />
                    <label htmlFor="hasGiAuth" className={styles.checkboxLabel}>
                      I hold an official <strong>Authorized User Certificate</strong> from the GI Registry of India
                    </label>
                  </div>

                  {hasGiAuth && (
                    <div className={styles.giFields}>
                      <div className={styles.fieldGroup}>
                        <label htmlFor="giNumber" className={styles.label}>
                          GI Authorized User Number *
                        </label>
                        <input
                          id="giNumber"
                          type="text"
                          required={hasGiAuth}
                          value={giNumber}
                          onChange={(e) => setGiNumber(e.target.value)}
                          placeholder="e.g. GI/AU/7890/12"
                          className={styles.input}
                        />
                      </div>
                      <div className={styles.fileBox}>
                        <Upload size={24} style={{ color: 'var(--color-primary)' }} />
                        <span>Upload GI Certificate (PDF or Image, max 8MB)</span>
                        <input type="file" accept="image/*,application/pdf" className={styles.fileInput} />
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <div className={styles.submitRow}>
                <button type="submit" disabled={isSubmitting} className={styles.submitBtn}>
                  {isSubmitting ? 'Submitting Application...' : 'Submit Application for Audit'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </>
  );
}
