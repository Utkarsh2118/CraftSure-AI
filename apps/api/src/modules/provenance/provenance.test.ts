import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import { computeProvenanceHash } from '../admin/admin.router';

describe('Public Provenance Verification API (GET /api/provenance/verify/:code)', () => {
  const app = createApp();
  const certCode = 'CS-CERT-2026-AABBCCDDEEFF0011';
  const productId = '11111111-1111-4111-8111-111111111111';
  const artisanId = '22222222-2222-4222-8222-222222222222';

  const validHash = computeProvenanceHash({
    certificateCode: certCode,
    productId,
    artisanId,
    verificationTier: 'master_craftsperson',
    giAuthorizationStatus: 'gi_authorized_user',
    giAuthorizedUserNumber: 'GI/AU/100',
    craftOriginSummary: 'Lucknow Chikankari crafted by Awadh Heritage Crafts (Old Chowk, Lucknow, Uttar Pradesh)',
    craftDefinitionId: null,
    districtId: null,
  });

  const mockCertificateQuery = (row: {
    productStatus: string;
    artisanApprovalStatus: string;
  } | null) => {
    let callCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => {
        callCount += 1;
        if (callCount === 1) {
          return {
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  leftJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(
                      row
                        ? [
                            {
                              certificate: {
                                id: '33333333-3333-4333-8333-333333333333',
                                certificateCode: certCode,
                                productId,
                                artisanId,
                                craftDefinitionId: null,
                                districtId: null,
                                verificationTier: 'master_craftsperson',
                                giAuthorizationStatus: 'gi_authorized_user',
                                giAuthorizedUserNumber: 'GI/AU/100',
                                craftOriginSummary:
                                  'Lucknow Chikankari crafted by Awadh Heritage Crafts (Old Chowk, Lucknow, Uttar Pradesh)',
                                provenanceHash: validHash,
                                status: 'active',
                                revocationReason: null,
                                issuedAt: new Date('2026-01-15T00:00:00.000Z'),
                                revokedAt: null,
                              },
                              product: {
                                id: productId,
                                title: 'Chikankari Kurta',
                                category: 'textiles_handloom',
                                craftType: 'chikankari',
                                originDistrict: 'Lucknow',
                                originCluster: 'Old Chowk',
                                status: row.productStatus,
                              },
                              artisan: {
                                id: artisanId,
                                shopName: 'Awadh Heritage Crafts',
                                locationCity: 'Lucknow',
                                locationState: 'Uttar Pradesh',
                                approvalStatus: row.artisanApprovalStatus,
                              },
                              craft: null,
                              district: null,
                            },
                          ]
                        : [],
                    ),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([]),
          }),
        };
      }),
    })) as unknown as typeof db.select);
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 200 and verified certificate details for active product and approved artisan', async () => {
    mockCertificateQuery({ productStatus: 'active', artisanApprovalStatus: 'approved' });

    const res = await request(app).get(`/api/provenance/verify/${certCode}`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.certificate.certificateCode).toBe(certCode);
    expect(res.body.data.certificate.hashValid).toBe(true);
    expect(res.body.data.product.status).toBe('active');
    expect(res.body.data.artisan.approvalStatus).toBe('approved');
  });

  it('returns 404 without leaking certificate details when product is inactive', async () => {
    mockCertificateQuery({ productStatus: 'archived', artisanApprovalStatus: 'approved' });

    const res = await request(app).get(`/api/provenance/verify/${certCode}`);

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('CERTIFICATE_NOT_FOUND');
    expect(res.body.data).toBeUndefined();
  });

  it('returns 404 without leaking certificate details when artisan is not approved', async () => {
    mockCertificateQuery({ productStatus: 'active', artisanApprovalStatus: 'pending' });

    const res = await request(app).get(`/api/provenance/verify/${certCode}`);

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('CERTIFICATE_NOT_FOUND');
    expect(res.body.data).toBeUndefined();
  });

  it('returns 404 CERTIFICATE_NOT_FOUND for unknown certificate code', async () => {
    mockCertificateQuery(null);

    const res = await request(app).get('/api/provenance/verify/CS-CERT-2026-UNKNOWN00000000');

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('CERTIFICATE_NOT_FOUND');
  });
});
