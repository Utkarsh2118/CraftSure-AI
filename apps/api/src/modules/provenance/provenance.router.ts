import { Router } from 'express';
import type { Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import type { ApiResponse } from '@craftsure/shared-types';
import {
  db,
  provenanceCertificatesTable,
  productsTable,
  artisanProfilesTable,
  craftDefinitionsTable,
  districtsTable,
  adminAuditLogsTable,
} from '../../database';
import { computeProvenanceHash } from '../admin/admin.router';

export const provenanceRouter: Router = Router();

/**
 * GET /api/provenance/verify/:code
 * Public endpoint to verify a CraftSure Provenance & Authenticity Certificate by its code.
 * Recomputes SHA-256 provenanceHash to detect tampering and returns real DB state (active/revoked).
 */
provenanceRouter.get('/verify/:code', async (req: Request, res: Response) => {
  const code = typeof req.params['code'] === 'string' ? req.params['code'].trim() : '';
  if (!code) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Certificate code is required.' },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const rows = await db
      .select({
        certificate: provenanceCertificatesTable,
        product: productsTable,
        artisan: artisanProfilesTable,
        craft: craftDefinitionsTable,
        district: districtsTable,
      })
      .from(provenanceCertificatesTable)
      .leftJoin(productsTable, eq(provenanceCertificatesTable.productId, productsTable.id))
      .leftJoin(artisanProfilesTable, eq(provenanceCertificatesTable.artisanId, artisanProfilesTable.id))
      .leftJoin(
        craftDefinitionsTable,
        eq(provenanceCertificatesTable.craftDefinitionId, craftDefinitionsTable.id),
      )
      .leftJoin(districtsTable, eq(provenanceCertificatesTable.districtId, districtsTable.id))
      .where(eq(provenanceCertificatesTable.certificateCode, code));

    const match = rows[0];
    if (
      !match ||
      match.product?.status !== 'active' ||
      match.artisan?.approvalStatus !== 'approved'
    ) {
      res.status(404).json({
        ok: false,
        error: {
          code: 'CERTIFICATE_NOT_FOUND',
          message: `No provenance certificate found with code "${code}".`,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const cert = match.certificate;
    const expectedHash = computeProvenanceHash({
      certificateCode: cert.certificateCode,
      productId: cert.productId,
      artisanId: cert.artisanId,
      verificationTier: cert.verificationTier,
      giAuthorizationStatus: cert.giAuthorizationStatus,
      giAuthorizedUserNumber: cert.giAuthorizedUserNumber ?? null,
      craftOriginSummary: cert.craftOriginSummary,
      craftDefinitionId: cert.craftDefinitionId ?? null,
      districtId: cert.districtId ?? null,
    });
    const hashValid = expectedHash === cert.provenanceHash;

    const historyRows = await db
      .select({
        action: adminAuditLogsTable.action,
        createdAt: adminAuditLogsTable.createdAt,
      })
      .from(adminAuditLogsTable)
      .where(eq(adminAuditLogsTable.targetId, cert.productId))
      .orderBy(desc(adminAuditLogsTable.createdAt));

    res.json({
      ok: true,
      data: {
        certificate: {
          id: cert.id,
          certificateCode: cert.certificateCode,
          status: cert.status,
          revocationReason: cert.revocationReason,
          craftOriginSummary: cert.craftOriginSummary,
          verificationTier: cert.verificationTier,
          giAuthorizationStatus: cert.giAuthorizationStatus,
          giAuthorizedUserNumber: cert.giAuthorizedUserNumber,
          provenanceHash: cert.provenanceHash,
          hashValid,
          issuedAt: cert.issuedAt.toISOString(),
          revokedAt: cert.revokedAt ? cert.revokedAt.toISOString() : null,
        },
        product: match.product
          ? {
              id: match.product.id,
              title: match.product.title,
              category: match.product.category,
              craftType: match.product.craftType,
              originDistrict: match.product.originDistrict,
              originCluster: match.product.originCluster,
              status: match.product.status,
            }
          : null,
        artisan: match.artisan
          ? {
              id: match.artisan.id,
              shopName: match.artisan.shopName,
              locationCity: match.artisan.locationCity,
              locationState: match.artisan.locationState,
              approvalStatus: match.artisan.approvalStatus,
            }
          : null,
        craft: match.craft
          ? {
              slug: match.craft.slug,
              name: match.craft.name,
              giRegistered: match.craft.giRegistered,
              giRegistrationNumber: match.craft.giRegistrationNumber,
            }
          : null,
        district: match.district
          ? {
              slug: match.district.slug,
              name: match.district.name,
              division: match.district.division,
            }
          : null,
        verificationHistory: historyRows.map((h) => ({
          action: h.action,
          timestamp: h.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    console.error('[Provenance Verify Error]', (err as Error).message);
    res.status(500).json({
      ok: false,
      error: { code: 'DATABASE_ERROR', message: 'Failed to verify provenance certificate.' },
    } satisfies ApiResponse<never>);
  }
});
