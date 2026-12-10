'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, AlertTriangle, MapPin, Award, CheckCircle2, XCircle } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api, type CertificateVerificationData } from '@/lib/api/client';
import { formatDate } from '@/lib/utils/date';

export default function ProvenanceVerificationPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === 'string' ? decodeURIComponent(params.code) : '';

  const [data, setData] = useState<CertificateVerificationData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadCertificate = useCallback(async () => {
    if (!code) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await api.verifyProvenanceCertificate(code);
      setData(res);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to verify provenance certificate.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [code]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!code) {
        if (active) setIsLoading(false);
        return;
      }
      try {
        const res = await api.verifyProvenanceCertificate(code);
        if (!active) return;
        setData(res);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to verify provenance certificate.',
        );
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <>
      <Header />
      <main id="main-content" className="container" style={{ padding: '2.5rem 0 4rem', maxWidth: 820 }}>
        {isLoading ? (
          <p style={{ textAlign: 'center', color: 'var(--color-text-secondary)' }}>
            Verifying CraftSure Provenance Certificate...
          </p>
        ) : errorMessage ? (
          <div
            role="alert"
            style={{
              padding: 20,
              borderRadius: 12,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              display: 'grid',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} />
              <span>{errorMessage}</span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => void loadCertificate()}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: '1px solid #b91c1c',
                  background: '#fff',
                  color: '#b91c1c',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Retry
              </button>
            </div>
          </div>
        ) : !data ? (
          <div style={{ textAlign: 'center', padding: '3rem 0' }}>
            <h1>Certificate Not Found</h1>
            <p style={{ color: 'var(--color-text-secondary)', margin: '0.75rem 0 1.5rem' }}>
              No CraftSure AI provenance certificate matches code &ldquo;{code}&rdquo;.
            </p>
            <Link href="/browse">Return to Marketplace</Link>
          </div>
        ) : (
          <article
            style={{
              padding: 28,
              borderRadius: 14,
              border: '1px solid var(--color-border-light, #e5e7eb)',
              background: '#fff',
              display: 'grid',
              gap: 20,
            }}
          >
            <header
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 12,
                flexWrap: 'wrap',
                borderBottom: '1px solid #f1f5f9',
                paddingBottom: 16,
              }}
            >
              <div>
                <p style={{ margin: '0 0 6px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                  CRAFTSURE AI VERIFIABLE PROVENANCE RECORD
                </p>
                <h1 style={{ margin: 0, fontSize: '1.6rem' }}>
                  {data.certificate.certificateCode}
                </h1>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {data.certificate.status === 'active' && data.certificate.hashValid ? (
                  <Badge variant="gi">
                    <CheckCircle2 size={13} style={{ marginRight: 4 }} />
                    Active &amp; Hash Verified
                  </Badge>
                ) : (
                  <Badge variant="status">
                    <XCircle size={13} style={{ marginRight: 4 }} />
                    {data.certificate.status === 'revoked' ? 'Revoked' : 'Verification Warning'}
                  </Badge>
                )}
              </div>
            </header>

            {data.certificate.status === 'revoked' && (
              <div
                role="alert"
                style={{
                  padding: 14,
                  borderRadius: 8,
                  background: '#fef2f2',
                  color: '#b91c1c',
                  border: '1px solid #fecaca',
                }}
              >
                <strong>Certificate Revoked:</strong>{' '}
                {data.certificate.revocationReason ?? 'Revoked by platform administrator.'}
              </div>
            )}

            <p style={{ margin: 0, fontSize: '1.02rem', lineHeight: 1.6 }}>
              {data.certificate.craftOriginSummary}
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 14,
                padding: 16,
                borderRadius: 10,
                background: '#faf8f5',
              }}
            >
              <div>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Award size={15} /> Artisan Workshop
                </strong>
                <p style={{ margin: '4px 0 0', fontSize: '0.92rem' }}>
                  {data.artisan?.shopName ?? 'Verified Workshop'}
                  <br />
                  Tier: {data.certificate.verificationTier.replace(/_/g, ' ')}
                </p>
              </div>
              <div>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={15} /> Craft &amp; Origin
                </strong>
                <p style={{ margin: '4px 0 0', fontSize: '0.92rem' }}>
                  {data.craft?.name ?? data.product?.craftType ?? 'Traditional Craft'}
                  <br />
                  {data.district?.name ?? data.product?.originDistrict ?? 'Uttar Pradesh'}
                </p>
              </div>
              <div>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={15} /> GI Authorization
                </strong>
                <p style={{ margin: '4px 0 0', fontSize: '0.92rem' }}>
                  {data.certificate.giAuthorizationStatus.replace(/_/g, ' ')}
                  {data.certificate.giAuthorizedUserNumber
                    ? ` (${data.certificate.giAuthorizedUserNumber})`
                    : ''}
                </p>
              </div>
            </div>

            <div style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', wordBreak: 'break-all' }}>
              <div>
                <strong>Issued:</strong> {formatDate(data.certificate.issuedAt)}
              </div>
              <div>
                <strong>SHA-256 Provenance Hash:</strong> <code>{data.certificate.provenanceHash}</code>
              </div>
            </div>

            {data.product && (
              <div>
                <Link href={`/products/${data.product.id}`} style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                  View Product Listing: {data.product.title} &rarr;
                </Link>
              </div>
            )}
          </article>
        )}
      </main>
    </>
  );
}
