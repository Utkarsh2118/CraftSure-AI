'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Award, FileCheck2, Info } from 'lucide-react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  api,
  type ModeratedProduct,
  type ProductProvenanceData,
} from '@/lib/api/client';
import { useArtisanStudio } from '@/components/dashboard/ArtisanShell';
import { Badge } from '@/components/ui/Badge/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatDate } from '@/lib/utils/date';
import styles from './page.module.css';

interface ProductCertRow {
  readonly product: ModeratedProduct;
  readonly provenance: ProductProvenanceData | null;
}

export default function ArtisanVerificationPage() {
  const studio = useArtisanStudio();
  const { token } = useAuth();

  const [fetchedProfile, setFetchedProfile] = useState<ArtisanProfile | null>(null);
  const [certRows, setCertRows] = useState<ProductCertRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeProfile = studio?.artisanProfile ?? fetchedProfile;

  useEffect(() => {
    if (!token) return;
    let active = true;

    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const [profileData, products] = await Promise.all([
          studio?.artisanProfile
            ? Promise.resolve(studio.artisanProfile)
            : api.getMyArtisanProfile(token),
          api.getMyProducts(token),
        ]);
        if (!active) return;
        setFetchedProfile(profileData);

        const activeProducts = products.filter((p) => p.status === 'active');
        const provenanceResults = await Promise.all(
          activeProducts.map(async (product) => ({
            product,
            provenance: await api.getProductProvenance(product.id).catch(() => null),
          })),
        );
        if (!active) return;
        setCertRows(provenanceResults);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load verification and provenance state.',
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [studio?.artisanProfile, token]);

  if (loading) {
    return (
      <div className={styles.page}>
        <Skeleton height="120px" />
        <Skeleton height="240px" />
      </div>
    );
  }

  if (error || !activeProfile) {
    return (
      <ErrorMessage
        title="Verification Details Unavailable"
        message={error ?? 'Artisan verification details could not be retrieved.'}
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Trust &amp; Statutory Compliance</p>
        <h1 className={styles.title}>
          <ShieldCheck size={24} aria-hidden={true} /> Verification &amp; Provenance
        </h1>
        <p className={styles.subtitle}>
          Store approval, identity vetting, and statutory GI authorization are audited
          independently by CraftSure AI administrators.
        </p>
      </header>

      <div className={styles.noticeBox} role="note">
        <Info size={18} aria-hidden={true} />
        <span>
          <strong>Authenticity &amp; GI Separation:</strong> Workshop approval does not grant
          statutory Geographical Indication (GI) rights, and AI visual similarity never proves
          authenticity or government recognition.
        </span>
      </div>

      <section className={styles.grid} aria-label="Decoupled Verification Status">
        <article className={styles.card}>
          <h2 className={styles.cardTitle}>1. Store Operations (ApprovalStatus)</h2>
          <Badge variant="status">{activeProfile.approvalStatus}</Badge>
          <p className={styles.cardDesc}>
            Controls whether your workshop can publish products and receive buyer orders.
          </p>
          {activeProfile.verifiedAt && (
            <p className={styles.metaLine}>
              <strong>Verified Date:</strong> {formatDate(activeProfile.verifiedAt)}
            </p>
          )}
          {activeProfile.approvalNote && (
            <p className={styles.metaLine}>
              <strong>Reviewer Note:</strong> {activeProfile.approvalNote}
            </p>
          )}
        </article>

        <article className={styles.card}>
          <h2 className={styles.cardTitle}>2. Identity Tier (VerificationTier)</h2>
          <Badge variant="category">{activeProfile.verificationTier.replace(/_/g, ' ')}</Badge>
          <p className={styles.cardDesc}>
            Reflects verified craftsperson identity and Ministry of Textiles Pehchan credentials.
          </p>
          <p className={styles.metaLine}>
            <strong>Pehchan Card:</strong>{' '}
            {activeProfile.artisanPehchanCardNumber ?? 'Not submitted'}
          </p>
        </article>

        <article className={styles.card}>
          <h2 className={styles.cardTitle}>3. Statutory GI Rights</h2>
          <Badge variant="gi">{activeProfile.giAuthorizationStatus.replace(/_/g, ' ')}</Badge>
          <p className={styles.cardDesc}>
            GI badges appear on products only when a valid Authorized User certificate is verified
            by platform administrators.
          </p>
          <p className={styles.metaLine}>
            <strong>GI Authorized User No.:</strong>{' '}
            {activeProfile.giAuthorizedUserNumber ?? 'Not submitted'}
          </p>
        </article>
      </section>

      <section className={styles.panel} aria-label="Published Product Provenance Certificates">
        <h2 className={styles.panelTitle}>
          <FileCheck2 size={18} aria-hidden={true} /> Published Product Provenance Certificates
        </h2>
        {certRows.length === 0 ? (
          <p className={styles.emptyText}>
            No published products found. Provenance certificates can be issued by administrators
            after a product is published.
          </p>
        ) : (
          <ul className={styles.certList}>
            {certRows.map(({ product, provenance }) => (
              <li key={product.id} className={styles.certItem}>
                <div>
                  <strong className={styles.certTitle}>{product.title}</strong>
                  <p className={styles.certMeta}>
                    {provenance?.certificate
                      ? `Certificate ${provenance.certificate.certificateCode} (${provenance.certificate.status})`
                      : 'No provenance certificate issued yet'}
                  </p>
                </div>
                {provenance?.certificate ? (
                  <Link
                    href={`/provenance/${encodeURIComponent(provenance.certificate.certificateCode)}`}
                    className={styles.verifyLink}
                  >
                    <Award size={15} aria-hidden={true} /> View Certificate
                  </Link>
                ) : (
                  <Badge variant="category">Pending Issuance</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
