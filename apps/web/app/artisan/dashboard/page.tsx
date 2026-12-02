'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Award,
  MapPin,
  Store,
  AlertTriangle,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { api } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import type { ArtisanProfile } from '@craftsure/shared-types';
import styles from './page.module.css';

export default function ArtisanDashboardPage() {
  const router = useRouter();
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();

  const [verifiedProfile, setVerifiedProfile] = useState<ArtisanProfile | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const needsBackendCheck = !authLoading && !!user && !!token && profile?.role === 'artisan';
  const isCheckingStatus = authLoading || (needsBackendCheck && checkedToken !== token);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.replace('/auth/sign-in?returnUrl=/artisan/dashboard');
      return;
    }

    if (!token || !profile || profile.role !== 'artisan') {
      return;
    }

    let mounted = true;
    async function verifyArtisanStudioAccess(activeToken: string) {
      try {
        const fetched = await api.getMyArtisanProfile(activeToken);
        if (!mounted) return;

        if (!fetched || fetched.approvalStatus !== 'approved') {
          setCheckedToken(activeToken);
          router.replace('/artisan/apply');
          return;
        }

        setStatusError(null);
        setVerifiedProfile(fetched);
      } catch (err) {
        if (!mounted) return;
        setStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to verify your artisan studio approval status with the server.',
        );
      } finally {
        if (mounted) {
          setCheckedToken(activeToken);
        }
      }
    }

    void verifyArtisanStudioAccess(token);
    return () => {
      mounted = false;
    };
  }, [authLoading, user, token, profile, router]);

  if (authLoading || isCheckingStatus) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem' }}>
              Verifying artisan studio credentials...
            </p>
          </div>
        </main>
      </>
    );
  }

  if (!user) {
    return null;
  }

  if (profileError || statusError) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container">
            <div role="alert" className={`${styles.stateBox} ${styles.stateBoxError}`}>
              <AlertTriangle size={44} style={{ color: '#dc2626', marginBottom: 14 }} />
              <h1 style={{ fontSize: '1.4rem', marginBottom: 10 }}>Verification Unavailable</h1>
              <p style={{ fontSize: '0.95rem', lineHeight: 1.55, marginBottom: 20 }}>
                {profileError || statusError}
              </p>
              <div className={styles.actions} style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => void refreshProfile()}
                  className={styles.primaryBtn}
                >
                  Retry Verification
                </button>
                <Link href="/browse" className={styles.secondaryBtn}>
                  Return to Catalogue
                </Link>
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  if (profile?.role !== 'artisan' || !verifiedProfile || verifiedProfile.approvalStatus !== 'approved') {
    const isAdmin = profile?.role === 'store_admin' || profile?.role === 'platform_admin';
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container">
            <div role="alert" className={`${styles.stateBox} ${styles.stateBoxError}`}>
              <AlertTriangle size={44} style={{ color: '#dc2626', marginBottom: 14 }} />
              <h1 style={{ fontSize: '1.4rem', marginBottom: 10 }}>Access Denied</h1>
              <p style={{ fontSize: '0.95rem', lineHeight: 1.55, marginBottom: 22 }}>
                Artisan Studio is restricted to approved artisan workshops verified by CraftSure AI.
              </p>
              <div className={styles.actions} style={{ justifyContent: 'center' }}>
                {isAdmin ? (
                  <Link href="/admin" className={styles.primaryBtn}>
                    Go to Admin Console <ArrowRight size={16} />
                  </Link>
                ) : (
                  <Link href="/artisan/apply" className={styles.primaryBtn}>
                    View Application Status / Apply <ArrowRight size={16} />
                  </Link>
                )}
                <Link href="/browse" className={styles.secondaryBtn}>
                  Browse Crafts
                </Link>
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <span className={styles.eyebrow}>
              <Sparkles size={14} /> Artisan Studio • Verified Workshop
            </span>
            <h1 className={styles.title}>{verifiedProfile.shopName}</h1>
            <p className={styles.subtitle}>
              {verifiedProfile.bio ||
                'Verified Uttar Pradesh artisan workshop connected to CraftSure AI regional discovery.'}
            </p>
            <div className={styles.metaRow}>
              <span className={styles.badge}>
                <ShieldCheck size={14} /> Store Approved
              </span>
              <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                <Award size={14} /> Tier: {verifiedProfile.verificationTier.replace(/_/g, ' ')}
              </span>
              <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                GI Status: {verifiedProfile.giAuthorizationStatus.replace(/_/g, ' ')}
              </span>
            </div>
          </header>

          <section className={styles.grid} aria-label="Workshop Overview">
            <article className={styles.card}>
              <h2 className={styles.cardTitle}>
                <MapPin size={18} /> Origin & Craft Heritage
              </h2>
              <p className={styles.cardText}>
                <strong>Location:</strong> {verifiedProfile.location.city},{' '}
                {verifiedProfile.location.state}
                {verifiedProfile.clusterOrVillage ? ` (${verifiedProfile.clusterOrVillage})` : ''}
                <br />
                <strong>Specializations:</strong>{' '}
                {verifiedProfile.craftSpecializations.join(', ') || 'Traditional Craft'}
              </p>
            </article>

            <article className={styles.card}>
              <h2 className={styles.cardTitle}>
                <Award size={18} /> Verification Credentials
              </h2>
              <p className={styles.cardText}>
                <strong>Pehchan Card:</strong>{' '}
                {verifiedProfile.artisanPehchanCardNumber ?? 'Not submitted'}
                <br />
                <strong>GI Authorized User No:</strong>{' '}
                {verifiedProfile.giAuthorizedUserNumber ?? 'Not submitted'}
              </p>
            </article>
          </section>

          <section className={styles.cardWide} aria-label="Studio Actions">
            <h2 className={styles.cardTitle}>
              <Store size={18} /> Storefront & Provenance Readiness
            </h2>
            <p className={styles.cardText}>
              Your workshop is approved to participate in the CraftSure AI verified catalogue.
              Statutory GI badges are displayed on products independently once your GI Authorized
              User certificate is validated by platform administrators.
            </p>
            {verifiedProfile.approvalNote && (
              <p className={styles.cardText}>
                <strong>Reviewer Note:</strong> {verifiedProfile.approvalNote}
              </p>
            )}
            <div className={styles.actions}>
              <Link href="/browse" className={styles.primaryBtn}>
                Explore Regional Catalogue <ArrowRight size={16} />
              </Link>
              <Link href="/districts" className={styles.secondaryBtn}>
                View UP ODOP Districts
              </Link>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
