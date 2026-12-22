import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { eq, desc, and, inArray } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type {
  ApiResponse,
  ArtisanProfile,
  ApprovalStatus,
  VerificationTier,
  GiAuthorizationStatus,
} from '@craftsure/shared-types';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { artisansMap } from '../artisans';
import {
  db,
  artisanProfilesTable,
  adminAuditLogsTable,
  usersTable,
  productsTable,
  districtsTable,
  ordersTable,
  orderItemsTable,
  provenanceCertificatesTable,
  craftDefinitionsTable,
  storesTable,
  storeApplicationsTable,
  storeMembersTable,
} from '../../database';
import {
  mapDbRowToProduct,
  fetchImagesForProducts,
  fetchLatestProductModerationNotes,
} from '../products/products.router';
import { paymentsService } from '../payments/payments.service';

export const adminRouter: Router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isValidUuid = (id?: string): boolean => typeof id === 'string' && UUID_REGEX.test(id);

// Resilient in-memory audit log for fast testing & offline fallback
export const adminAuditLogs: Array<{
  id: string;
  actorId: string;
  action: string;
  targetEntity: string;
  targetId: string;
  previousState: unknown;
  newState: unknown;
  timestamp: string;
}> = [];

const decisionSchema = z.object({
  approvalStatus: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  verificationTier: z
    .enum([
      'unverified',
      'identity_verified',
      'master_craftsperson',
      'state_awardee',
      'national_awardee',
      'shilp_guru',
    ])
    .optional(),
  giAuthorizationStatus: z
    .enum(['none', 'submitted_for_review', 'gi_authorized_user', 'revoked'])
    .optional(),
  approvalNote: z.string().optional(),
});

/**
 * GET /api/admin/verifications
 * Lists artisan profiles pending verification or review.
 * Protected: requires store_admin or platform_admin.
 * Security: Never falls back to in-memory profiles outside test baseline mode.
 */
adminRouter.get(
  '/verifications',
  requireAuth,
  requireExactRole('platform_admin'),
  async (_req: Request, res: Response) => {
    try {
      const dbProfiles = await db
        .select()
        .from(artisanProfilesTable)
        .orderBy(desc(artisanProfilesTable.createdAt));

      const mapped = dbProfiles.map((p) => ({
        id: p.id,
        userId: p.userId,
        shopName: p.shopName,
        bio: p.bio,
        districtId: p.districtId ?? 'dist-lucknow',
        clusterOrVillage: p.clusterOrVillage ?? undefined,
        location: { city: p.locationCity, state: p.locationState },
        craftSpecializations: p.craftSpecializations,
        approvalStatus: p.approvalStatus as ApprovalStatus,
        approvalNote: p.approvalNote,
        verificationTier: p.verificationTier as VerificationTier,
        artisanPehchanCardNumber: p.artisanPehchanCardNumber,
        giAuthorizationStatus: p.giAuthorizationStatus as GiAuthorizationStatus,
        giAuthorizedUserNumber: p.giAuthorizedUserNumber,
        giCertificateDocumentUrl: p.giCertificateDocumentUrl,
        verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : undefined,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      }));

      // In production/development, strictly return persisted DB rows (even if empty []).
      // Only use in-memory test baseline when NODE_ENV === 'test' and DB has no rows.
      if (process.env['NODE_ENV'] !== 'test' || mapped.length > 0) {
        res.json({ ok: true, data: mapped });
        return;
      }
    } catch (err) {
      if (process.env['NODE_ENV'] !== 'test') {
        console.error('[Admin DB Query Error]', (err as Error).message);
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'DATABASE_ERROR',
            message: 'Failed to retrieve verification records from database.',
          },
        };
        res.status(500).json(errorBody);
        return;
      }
      console.warn('[Admin DB Query Warning]', (err as Error).message);
    }

    const items = Array.from(artisansMap.values());
    res.json({ ok: true, data: items });
  },
);

/**
 * POST /api/admin/verifications/:id/decision
 * Updates verification tier, GI authorization, or approval status with an immutable audit trail.
 * Protected: requires store_admin or platform_admin (modifying giAuthorizationStatus requires platform_admin).
 * Security Rules:
 * 1. Fetches artisan profile strictly from PostgreSQL for UUIDs (never falls back to in-memory profiles).
 * 2. Prevents self-approval (admin cannot review their own application).
 * 3. Rejects giAuthorizationStatus changes from non-platform_admin callers with HTTP 403.
 * 4. Atomic transaction updates profile, handles role transition, and writes immutable audit log.
 * 5. Preserves admin roles when approved; never demotes admin roles on rejection.
 * 6. Uses genuine UUIDs for actor and target in audit log; strictly removes fake user insertion.
 */
adminRouter.post(
  '/verifications/:id/decision',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const adminUser = req.user!;

    // 1. Fetch artisan profile: strictly from database for genuine profiles (UUIDs)
    let artisan: ArtisanProfile | undefined;
    if (isValidUuid(id)) {
      try {
        const [dbProfile] = await db
          .select()
          .from(artisanProfilesTable)
          .where(eq(artisanProfilesTable.id, id));

        if (dbProfile) {
          artisan = {
            id: dbProfile.id,
            userId: dbProfile.userId,
            shopName: dbProfile.shopName,
            bio: dbProfile.bio,
            districtId: dbProfile.districtId ?? 'dist-lucknow',
            clusterOrVillage: dbProfile.clusterOrVillage ?? undefined,
            location: { city: dbProfile.locationCity, state: dbProfile.locationState },
            craftSpecializations: dbProfile.craftSpecializations,
            approvalStatus: dbProfile.approvalStatus as ApprovalStatus,
            approvalNote: dbProfile.approvalNote,
            verificationTier: dbProfile.verificationTier as VerificationTier,
            artisanPehchanCardNumber: dbProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: dbProfile.giAuthorizationStatus as GiAuthorizationStatus,
            giAuthorizedUserNumber: dbProfile.giAuthorizedUserNumber,
            giCertificateDocumentUrl: dbProfile.giCertificateDocumentUrl,
            verifiedAt: dbProfile.verifiedAt ? dbProfile.verifiedAt.toISOString() : undefined,
            createdAt: dbProfile.createdAt.toISOString(),
            updatedAt: dbProfile.updatedAt.toISOString(),
          };
        }
      } catch (err) {
        console.error('[Admin DB Query Error]', (err as Error).message);
        res.status(500).json({
          ok: false,
          error: {
            code: 'DATABASE_ERROR',
            message: 'Failed to query artisan profile from database.',
          },
        });
        return;
      }

      // STRICT NON-NEGOTIABLE RULE:
      // Admin approval must NEVER use an in-memory artisan profile as a fallback
      // when the database lookup fails or returns no persisted profile.
      if (!artisan) {
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: { code: 'ARTISAN_NOT_FOUND', message: `Artisan with ID "${id}" was not found in the database.` },
        };
        res.status(404).json(errorBody);
        return;
      }
    } else if (process.env['NODE_ENV'] === 'test') {
      // In-memory lookup strictly permitted ONLY for non-UUID test baseline fixtures in test environment
      artisan = artisansMap.get(id);
      if (!artisan) {
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: { code: 'ARTISAN_NOT_FOUND', message: `Artisan with ID "${id}" was not found.` },
        };
        res.status(404).json(errorBody);
        return;
      }
    } else {
      // In production, all valid artisan profiles must have a genuine UUID
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: { code: 'ARTISAN_NOT_FOUND', message: `Artisan with ID "${id}" was not found.` },
      };
      res.status(404).json(errorBody);
      return;
    }

    // 2. Prevent self-approval (Rule 3)
    if (artisan.userId === adminUser.id) {
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Administrators cannot approve or review their own artisan application.',
        },
      };
      res.status(403).json(errorBody);
      return;
    }

    const parseResult = decisionSchema.safeParse(req.body);
    if (!parseResult.success) {
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid decision payload.',
          details: parseResult.error.flatten().fieldErrors,
        },
      };
      res.status(400).json(errorBody);
      return;
    }

    const { approvalStatus, verificationTier, giAuthorizationStatus, approvalNote } =
      parseResult.data;

    // Enforce platform_admin exclusivity for statutory GI authorization modifications (docs/architecture.md)
    if (giAuthorizationStatus !== undefined && adminUser.role !== 'platform_admin') {
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Only platform administrators can modify statutory GI authorization status.',
        },
      };
      res.status(403).json(errorBody);
      return;
    }

    const previousState = {
      approvalStatus: artisan.approvalStatus,
      verificationTier: artisan.verificationTier,
      giAuthorizationStatus: artisan.giAuthorizationStatus,
    };

    const newApprovalStatus = (approvalStatus as ApprovalStatus) ?? artisan.approvalStatus;
    const newVerificationTier = (verificationTier as VerificationTier) ?? artisan.verificationTier;
    const newGiStatus =
      (giAuthorizationStatus as GiAuthorizationStatus) ?? artisan.giAuthorizationStatus;
    const newApprovalNote = approvalNote ?? artisan.approvalNote;
    const nowIso = new Date().toISOString();
    const isNowVerified =
      newGiStatus === 'gi_authorized_user' || newApprovalStatus === 'approved';
    const newVerifiedAt = isNowVerified ? (artisan.verifiedAt ?? nowIso) : artisan.verifiedAt;

    const updatedArtisan: ArtisanProfile = {
      ...artisan,
      approvalStatus: newApprovalStatus,
      verificationTier: newVerificationTier,
      giAuthorizationStatus: newGiStatus,
      approvalNote: newApprovalNote,
      verifiedAt: newVerifiedAt,
      updatedAt: nowIso,
    };

    const auditId = randomUUID();
    const auditRecord = {
      id: auditId,
      actorId: adminUser.id,
      action: 'UPDATE_ARTISAN_VERIFICATION',
      targetEntity: 'artisan_profile',
      targetId: artisan.id,
      previousState,
      newState: {
        approvalStatus: updatedArtisan.approvalStatus,
        verificationTier: updatedArtisan.verificationTier,
        giAuthorizationStatus: updatedArtisan.giAuthorizationStatus,
      },
      timestamp: nowIso,
    };

    // 3. Atomic PostgreSQL transaction: update profile, transition user role, write audit log
    const canPersistDb =
      isValidUuid(artisan.id) &&
      (isValidUuid(adminUser.id) || process.env['NODE_ENV'] === 'test');

    if (canPersistDb) {
      const actorUuid = isValidUuid(adminUser.id)
        ? adminUser.id
        : '00000000-0000-4000-a000-000000000001';

      try {
        await db.transaction(async (tx) => {
          // (a) Update artisan profile
          await tx
            .update(artisanProfilesTable)
            .set({
              approvalStatus: updatedArtisan.approvalStatus,
              verificationTier: updatedArtisan.verificationTier,
              giAuthorizationStatus: updatedArtisan.giAuthorizationStatus,
              approvalNote: updatedArtisan.approvalNote,
              verifiedAt: updatedArtisan.verifiedAt ? new Date(updatedArtisan.verifiedAt) : null,
              updatedAt: new Date(),
            })
            .where(eq(artisanProfilesTable.id, artisan!.id));

          // (b) User role transition
          if (isValidUuid(artisan!.userId)) {
            if (newApprovalStatus === 'approved') {
              // Promote only if current role is 'buyer' (never overwrite store_admin or platform_admin!)
              await tx
                .update(usersTable)
                .set({ role: 'artisan', updatedAt: new Date() })
                .where(
                  and(
                    eq(usersTable.id, artisan!.userId),
                    eq(usersTable.role, 'buyer'),
                  ),
                );
            } else if (newApprovalStatus === 'rejected' || newApprovalStatus === 'suspended') {
              // Demote only if current role is 'artisan' (never demote an admin!)
              await tx
                .update(usersTable)
                .set({ role: 'buyer', updatedAt: new Date() })
                .where(
                  and(
                    eq(usersTable.id, artisan!.userId),
                    eq(usersTable.role, 'artisan'),
                  ),
                );
            }
          }

          // (c) Write immutable audit log with real actor and target UUIDs (strictly NO fake admin user insertion)
          await tx.insert(adminAuditLogsTable).values({
            id: auditId,
            actorId: actorUuid,
            action: 'UPDATE_ARTISAN_VERIFICATION',
            targetEntity: 'artisan_profile',
            targetId: artisan!.id,
            previousState: JSON.stringify(previousState),
            newState: JSON.stringify(auditRecord.newState),
            createdAt: new Date(),
          });
        });
      } catch (dbErr) {
        console.error(
          '[Admin DB Decision Persistence Error] Atomic transaction failed:',
          (dbErr as Error).message,
        );
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'DATABASE_ERROR',
            message: 'Failed to record verification decision due to a database error.',
          },
        };
        res.status(500).json(errorBody);
        return;
      }
    }

    // Only commit to in-memory state and audit logs after successful database persistence (or test baseline)
    artisansMap.set(id, updatedArtisan);
    if (artisan.id !== id) {
      artisansMap.set(artisan.id, updatedArtisan);
    }
    adminAuditLogs.push(auditRecord);

    const responseBody: ApiResponse<{ artisan: typeof updatedArtisan; audit: typeof auditRecord }> =
      {
        ok: true,
        data: {
          artisan: updatedArtisan,
          audit: auditRecord,
        },
      };

    res.json(responseBody);
  },
);

/**
 * GET /api/admin/audit-logs
 * Retrieves immutable administrative audit trail from PostgreSQL or resilient cache.
 */
adminRouter.get(
  '/audit-logs',
  requireAuth,
  requireExactRole('platform_admin'),
  async (_req: Request, res: Response) => {
    try {
      const dbLogs = await db
        .select()
        .from(adminAuditLogsTable)
        .orderBy(desc(adminAuditLogsTable.createdAt));

      if (dbLogs && dbLogs.length > 0) {
        const mapped = dbLogs.map((l) => ({
          id: l.id,
          actorId: l.actorId,
          action: l.action,
          targetEntity: l.targetEntity,
          targetId: l.targetId,
          previousState: l.previousState ? JSON.parse(l.previousState) : null,
          newState: l.newState ? JSON.parse(l.newState) : {},
          timestamp: l.createdAt.toISOString(),
        }));

        res.json({ ok: true, data: mapped });
        return;
      }
    } catch (err) {
      console.warn('[Admin DB Audit Query Warning]', (err as Error).message);
    }

    res.json({
      ok: true,
      data: adminAuditLogs,
    });
  },
);

const productModerationQuerySchema = z.object({
  status: z.enum(['draft', 'active', 'out_of_stock', 'archived', 'all']).default('all'),
});

const productModerationDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(1000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === 'reject' && (!val.reason || val.reason.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'A rejection reason (at least 3 characters) is required.',
      });
    }
  });

/**
 * GET /api/admin/products
 * Lists artisan-submitted products for admin moderation (pending draft, active, archived/rejected).
 * Protected: requires store_admin or platform_admin.
 */
adminRouter.get(
  '/products',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const parsedQuery = productModerationQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid product moderation filter.',
          details: parsedQuery.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const { status } = parsedQuery.data;

    try {
      const rows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(status === 'all' ? undefined : eq(productsTable.status, status))
        .orderBy(desc(productsTable.updatedAt));

      const productIds = rows.map((r) => r.product.id);
      const [imagesMap, notesMap] = await Promise.all([
        fetchImagesForProducts(productIds),
        fetchLatestProductModerationNotes(productIds),
      ]);

      const items = rows.map((r) => {
        const mapped = mapDbRowToProduct(r, imagesMap);
        const note = notesMap.get(r.product.id);
        return {
          ...mapped,
          moderationNote: note?.reason ?? null,
          lastModerationAction: note?.action ?? null,
          lastModeratedAt: note?.timestamp ?? null,
        };
      });

      res.json({
        ok: true,
        data: items,
      });
    } catch (err) {
      console.error('[Admin Products Query Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to load products for moderation.',
        },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * PATCH /api/admin/products/:id/moderate
 * Approves or rejects a product and records an immutable admin audit log entry atomically.
 * Protected: requires store_admin or platform_admin.
 */
adminRouter.patch(
  '/products/:id/moderate',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user;
    if (!adminUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsedBody = productModerationDecisionSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid moderation decision payload.',
          details: parsedBody.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const { decision, reason } = parsedBody.data;

    try {
      const existingRows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          artisanUserId: artisanProfilesTable.userId,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(eq(productsTable.id, id));

      const match = existingRows[0];
      if (!match) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (match.artisanUserId && match.artisanUserId === adminUser.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Administrators cannot moderate their own artisan products.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const previousStatus = match.product.status;
      const nextStatus: typeof match.product.status =
        decision === 'approve'
          ? match.product.stockCount > 0
            ? 'active'
            : 'out_of_stock'
          : 'archived';

      const actionName = decision === 'approve' ? 'APPROVE_PRODUCT' : 'REJECT_PRODUCT';
      const actorUuid = isValidUuid(adminUser.id)
        ? adminUser.id
        : '00000000-0000-4000-a000-000000000001';
      const auditId = randomUUID();

      const updatedRow = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(productsTable)
          .set({
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(productsTable.id, id))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: auditId,
          actorId: actorUuid,
          action: actionName,
          targetEntity: 'product',
          targetId: id,
          previousState: JSON.stringify({ status: previousStatus }),
          newState: JSON.stringify({
            status: nextStatus,
            reason: reason ?? null,
          }),
        });

        return updated;
      });

      if (!updatedRow) {
        throw new Error('Product moderation update returned no row.');
      }

      const imagesMap = await fetchImagesForProducts([updatedRow.id]);
      const product = mapDbRowToProduct(
        {
          product: updatedRow,
          artisanShopName: match.artisanShopName,
          districtName: match.districtName,
        },
        imagesMap,
      );

      const auditRecord = {
        id: auditId,
        actorId: adminUser.id,
        action: actionName,
        targetEntity: 'product',
        targetId: id,
        previousState: { status: previousStatus },
        newState: { status: nextStatus, reason: reason ?? null },
        timestamp: new Date().toISOString(),
      };
      adminAuditLogs.push(auditRecord);

      res.json({
        ok: true,
        data: {
          product: {
            ...product,
            moderationNote: reason ?? null,
            lastModerationAction: actionName,
            lastModeratedAt: auditRecord.timestamp,
          },
          audit: auditRecord,
        },
      });
    } catch (err) {
      console.error('[Admin Product Moderation Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to persist product moderation decision.',
        },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * POST /api/admin/orders/reconcile-expired
 * Releases reserved stock for abandoned pending Razorpay orders past TTL.
 * Protected: requires store_admin or platform_admin.
 */
adminRouter.post(
  '/orders/reconcile-expired',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const ttlSchema = z.object({
      ttlMinutes: z.coerce.number().int().min(5).max(1440).default(30),
    });
    const parsed = ttlSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid reconciliation parameters.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const result = await paymentsService.releaseExpiredPendingOrders(parsed.data.ttlMinutes);
      res.json({
        ok: true,
        data: result,
      });
    } catch (err) {
      console.error('[Admin Order Reconcile Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to reconcile expired pending orders.',
        },
      } satisfies ApiResponse<never>);
    }
  },
);

export function computeProvenanceHash(payload: {
  certificateCode: string;
  productId: string;
  artisanId: string;
  verificationTier: string;
  giAuthorizationStatus: string;
  giAuthorizedUserNumber: string | null;
  craftOriginSummary: string;
  craftDefinitionId: string | null;
  districtId: string | null;
}): string {
  const canonical = JSON.stringify({
    certificateCode: payload.certificateCode,
    productId: payload.productId,
    artisanId: payload.artisanId,
    verificationTier: payload.verificationTier,
    giAuthorizationStatus: payload.giAuthorizationStatus,
    giAuthorizedUserNumber: payload.giAuthorizedUserNumber,
    craftOriginSummary: payload.craftOriginSummary,
    craftDefinitionId: payload.craftDefinitionId,
    districtId: payload.districtId,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

const ALLOWED_ORDER_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  pending: new Set(['confirmed', 'cancelled']),
  confirmed: new Set(['shipped', 'cancelled']),
  shipped: new Set(['delivered']),
  delivered: new Set(),
  cancelled: new Set(),
  refunded: new Set(),
};

/**
 * GET /api/admin/orders
 * Lists orders and real-time payment/fulfillment summary metrics for authorized admins.
 */
adminRouter.get(
  '/orders',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const querySchema = z.object({
      status: z
        .enum(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded', 'all'])
        .default('all'),
      paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded', 'all']).default('all'),
    });

    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid order filter parameters.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const allOrders = await db
        .select()
        .from(ordersTable)
        .orderBy(desc(ordersTable.createdAt));

      const summary = {
        totalOrders: allOrders.length,
        pendingOrders: allOrders.filter((o) => o.status === 'pending').length,
        confirmedOrders: allOrders.filter((o) => o.status === 'confirmed').length,
        shippedOrders: allOrders.filter((o) => o.status === 'shipped').length,
        deliveredOrders: allOrders.filter((o) => o.status === 'delivered').length,
        cancelledOrders: allOrders.filter((o) => o.status === 'cancelled').length,
        paidRevenuePaise: allOrders
          .filter((o) => o.paymentStatus === 'paid')
          .reduce((sum, o) => sum + o.totalInPaise, 0),
        pendingPaymentCount: allOrders.filter((o) => o.paymentStatus === 'pending').length,
      };

      const filtered = allOrders.filter((o) => {
        if (parsed.data.status !== 'all' && o.status !== parsed.data.status) return false;
        if (parsed.data.paymentStatus !== 'all' && o.paymentStatus !== parsed.data.paymentStatus) {
          return false;
        }
        return true;
      });

      const orderIds = filtered.map((o) => o.id);
      const itemRows =
        orderIds.length > 0
          ? await db
              .select()
              .from(orderItemsTable)
              .where(inArray(orderItemsTable.orderId, orderIds))
          : [];

      const itemsByOrder = new Map<string, typeof itemRows>();
      for (const item of itemRows) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item);
        itemsByOrder.set(item.orderId, list);
      }

      const orders = filtered.map((o) => ({
        id: o.id,
        buyerId: o.buyerId,
        buyerName: o.buyerName,
        buyerEmail: o.buyerEmail,
        buyerPhone: o.buyerPhone,
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        razorpayOrderId: o.razorpayOrderId,
        razorpayPaymentId: o.razorpayPaymentId,
        totalInPaise: o.totalInPaise,
        shippingCity: o.shippingCity,
        shippingState: o.shippingState,
        shippingPincode: o.shippingPincode,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
        lineItems: (itemsByOrder.get(o.id) ?? []).map((i) => ({
          productId: i.productId ?? '',
          quantity: i.quantity,
          snapshotPriceInPaise: i.snapshotPriceInPaise,
          snapshotTitle: i.snapshotTitle,
          snapshotImageUrl: i.snapshotImageUrl,
        })),
      }));

      res.json({
        ok: true,
        data: { orders, summary },
      });
    } catch (err) {
      console.error('[Admin Orders Query Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load orders from database.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * PATCH /api/admin/orders/:id/status
 * Advances order fulfillment status or cancels an unpaid order with audit logging.
 */
adminRouter.patch(
  '/orders/:id/status',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const bodySchema = z.object({
      status: z.enum(['confirmed', 'shipped', 'delivered', 'cancelled']),
      note: z.string().trim().max(500).optional(),
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid order status update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const nextStatus = parsed.data.status;

    try {
      const [existing] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
      if (!existing) {
        res.status(404).json({
          ok: false,
          error: { code: 'ORDER_NOT_FOUND', message: `Order "${id}" not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      const allowedNext = ALLOWED_ORDER_TRANSITIONS[existing.status];
      if (!allowedNext || !allowedNext.has(nextStatus)) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_ORDER_STATE',
            message: `Order in status "${existing.status}" cannot be transitioned to "${nextStatus}".`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (
        (nextStatus === 'shipped' || nextStatus === 'delivered') &&
        existing.paymentMethod !== 'cod' &&
        existing.paymentStatus !== 'paid'
      ) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'PAYMENT_REQUIRED',
            message: 'Online orders cannot be marked shipped or delivered before payment is paid.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (nextStatus === 'cancelled' && existing.paymentStatus === 'paid') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'REFUND_REQUIRED',
            message: 'Paid orders require a refund flow before cancellation.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const actorUuid = isValidUuid(adminUser.id)
        ? adminUser.id
        : '00000000-0000-4000-a000-000000000001';
      const auditId = randomUUID();
      const targetAuditUuid = isValidUuid(id)
        ? id
        : (() => {
            const hex = createHash('sha256').update(`order:${id}`).digest('hex');
            return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
          })();

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(ordersTable)
          .set({ status: nextStatus, updatedAt: new Date() })
          .where(
            and(
              eq(ordersTable.id, id),
              eq(ordersTable.status, existing.status),
              eq(ordersTable.paymentStatus, existing.paymentStatus),
            ),
          )
          .returning();

        if (!row) return null;

        if (nextStatus === 'cancelled') {
          const items = await tx
            .select({ productId: orderItemsTable.productId, quantity: orderItemsTable.quantity })
            .from(orderItemsTable)
            .where(eq(orderItemsTable.orderId, id));
          await paymentsService.restoreInventoryInTx(tx, items);
        }

        await tx.insert(adminAuditLogsTable).values({
          id: auditId,
          actorId: actorUuid,
          action: 'UPDATE_ORDER_STATUS',
          targetEntity: 'order',
          targetId: targetAuditUuid,
          previousState: JSON.stringify({ orderId: id, status: existing.status }),
          newState: JSON.stringify({
            orderId: id,
            status: nextStatus,
            note: parsed.data.note ?? null,
          }),
        });

        return row;
      });

      if (!updated) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'CONFLICT',
            message: 'Order state changed concurrently and could not be updated.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({
        ok: true,
        data: {
          id: updated.id,
          status: updated.status,
          paymentStatus: updated.paymentStatus,
        },
      });
    } catch (err) {
      console.error('[Admin Order Status Update Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to update order status.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * POST /api/admin/products/:id/certificate
 * Issues a verifiable CraftSure Provenance & Authenticity Certificate for an eligible
 * approved product from an approved artisan workshop.
 */
adminRouter.post(
  '/products/:id/certificate',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const rows = await db
        .select({
          product: productsTable,
          artisan: artisanProfilesTable,
          district: districtsTable,
          craft: craftDefinitionsTable,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .leftJoin(
          craftDefinitionsTable,
          eq(productsTable.craftDefinitionId, craftDefinitionsTable.id),
        )
        .where(eq(productsTable.id, id));

      const match = rows[0];
      if (!match) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product "${id}" not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      const { product, artisan, district, craft } = match;
      if (artisan?.userId && artisan.userId === adminUser.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Administrators cannot issue provenance certificates for their own artisan products.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (!product.artisanId || !artisan || artisan.approvalStatus !== 'approved') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INELIGIBLE_FOR_CERTIFICATE',
            message:
              'Authenticity certificates can only be issued for products from approved artisan workshops.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (product.status !== 'active' && product.status !== 'out_of_stock') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INELIGIBLE_FOR_CERTIFICATE',
            message: 'Product must be approved and published before issuing a certificate.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const certId = randomUUID();
      const entropyHex = randomBytes(8).toString('hex').toUpperCase();
      const certificateCode = `CS-CERT-${new Date().getFullYear()}-${entropyHex}`;
      const originLabel = [
        product.originCluster ?? artisan.clusterOrVillage,
        district?.name ?? product.originDistrict ?? artisan.locationCity,
        'Uttar Pradesh',
      ]
        .filter(Boolean)
        .join(', ');
      const craftOriginSummary = `${craft?.name ?? product.craftType} crafted by ${artisan.shopName} (${originLabel})`;
      const effectiveGiNumber =
        artisan.giAuthorizationStatus === 'gi_authorized_user'
          ? artisan.giAuthorizedUserNumber ?? null
          : null;

      const provenanceHash = computeProvenanceHash({
        certificateCode,
        productId: product.id,
        artisanId: artisan.id,
        verificationTier: artisan.verificationTier,
        giAuthorizationStatus: artisan.giAuthorizationStatus,
        giAuthorizedUserNumber: effectiveGiNumber,
        craftOriginSummary,
        craftDefinitionId: product.craftDefinitionId ?? null,
        districtId: product.districtId ?? null,
      });

      const actorUuid = isValidUuid(adminUser.id)
        ? adminUser.id
        : '00000000-0000-4000-a000-000000000001';

      const txResult = await db.transaction(async (tx) => {
        const existingCerts = await tx
          .select()
          .from(provenanceCertificatesTable)
          .where(
            and(
              eq(provenanceCertificatesTable.productId, id),
              eq(provenanceCertificatesTable.status, 'active'),
            ),
          );

        if (existingCerts.length > 0) {
          return { conflictCode: existingCerts[0]!.certificateCode, createdCert: null };
        }

        const [inserted] = await tx
          .insert(provenanceCertificatesTable)
          .values({
            id: certId,
            certificateCode,
            productId: product.id,
            artisanId: artisan.id,
            craftDefinitionId: product.craftDefinitionId ?? null,
            districtId: product.districtId ?? null,
            issuedByAdminId: actorUuid,
            verificationTier: artisan.verificationTier,
            giAuthorizationStatus: artisan.giAuthorizationStatus,
            giAuthorizedUserNumber:
              artisan.giAuthorizationStatus === 'gi_authorized_user'
                ? artisan.giAuthorizedUserNumber
                : null,
            craftOriginSummary,
            provenanceHash,
            status: 'active',
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actorUuid,
          action: 'ISSUE_PROVENANCE_CERTIFICATE',
          targetEntity: 'product',
          targetId: product.id,
          previousState: JSON.stringify({ certificateCode: null }),
          newState: JSON.stringify({
            certificateCode,
            provenanceHash,
            verificationTier: artisan.verificationTier,
            giAuthorizationStatus: artisan.giAuthorizationStatus,
          }),
        });

        return { conflictCode: null, createdCert: inserted };
      });

      if (txResult.conflictCode) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'CERTIFICATE_EXISTS',
            message: `Active certificate "${txResult.conflictCode}" already exists for this product.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      res.status(201).json({
        ok: true,
        data: txResult.createdCert,
      });
    } catch (err) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          ok: false,
          error: {
            code: 'CERTIFICATE_EXISTS',
            message: 'An active provenance certificate already exists for this product.',
          },
        } satisfies ApiResponse<never>);
        return;
      }
      console.error('[Admin Certificate Issue Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to issue provenance certificate.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * POST /api/admin/certificates/:id/revoke
 * Revokes an active authenticity certificate with a recorded reason and audit log.
 */
adminRouter.post(
  '/certificates/:id/revoke',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid certificate ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const bodySchema = z.object({
      reason: z.string().trim().min(3, 'A revocation reason is required.').max(500),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'A valid revocation reason is required.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(provenanceCertificatesTable)
        .where(eq(provenanceCertificatesTable.id, id));
      if (!existing) {
        res.status(404).json({
          ok: false,
          error: { code: 'CERTIFICATE_NOT_FOUND', message: `Certificate "${id}" not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      const actorUuid = isValidUuid(adminUser.id)
        ? adminUser.id
        : '00000000-0000-4000-a000-000000000001';

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(provenanceCertificatesTable)
          .set({
            status: 'revoked',
            revocationReason: parsed.data.reason,
            revokedAt: new Date(),
          })
          .where(eq(provenanceCertificatesTable.id, id))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actorUuid,
          action: 'REVOKE_PROVENANCE_CERTIFICATE',
          targetEntity: 'product',
          targetId: existing.productId,
          previousState: JSON.stringify({ certificateCode: existing.certificateCode, status: existing.status }),
          newState: JSON.stringify({
            certificateCode: existing.certificateCode,
            status: 'revoked',
            reason: parsed.data.reason,
          }),
        });

        return row;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      console.error('[Admin Certificate Revoke Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to revoke provenance certificate.' },
      } satisfies ApiResponse<never>);
    }
  },
);

// ── Platform Admin Store Onboarding & Governance (Phase 1.3.4) ───────────────

adminRouter.get(
  '/store-applications',
  requireAuth,
  requireExactRole('platform_admin'),
  async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(storeApplicationsTable)
        .orderBy(desc(storeApplicationsTable.createdAt));
      res.json({ ok: true, data: rows });
    } catch (err) {
      console.error('[Admin Store Applications Query Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load store applications.' },
      } satisfies ApiResponse<never>);
    }
  },
);

const storeAppDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'changes_requested']),
    reviewNote: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.decision !== 'approve' && (!val.reviewNote || val.reviewNote.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reviewNote'],
        message: 'A review note (at least 3 characters) is required for rejection or changes.',
      });
    }
  });

adminRouter.post(
  '/store-applications/:id/decision',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid store application ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = storeAppDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store application decision payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const [appRow] = await tx
          .select()
          .from(storeApplicationsTable)
          .where(eq(storeApplicationsTable.id, id))
          .for('update');

        if (!appRow) {
          return { status: 404 as const, code: 'NOT_FOUND', message: 'Store application not found.' };
        }
        if (appRow.applicantUserId === adminUser.id) {
          return {
            status: 403 as const,
            code: 'FORBIDDEN',
            message: 'Administrators cannot review their own store application.',
          };
        }
        if (appRow.status !== 'pending') {
          return {
            status: 409 as const,
            code: 'CONFLICT',
            message: 'Store application has already been reviewed.',
          };
        }

        const actorUuid = isValidUuid(adminUser.id)
          ? adminUser.id
          : '00000000-0000-4000-a000-000000000001';
        const now = new Date();

        if (parsed.data.decision !== 'approve') {
          const [updatedApp] = await tx
            .update(storeApplicationsTable)
            .set({
              status: parsed.data.decision === 'reject' ? 'rejected' : 'changes_requested',
              reviewedByAdminId: actorUuid,
              reviewNote: parsed.data.reviewNote ?? null,
              reviewedAt: now,
              updatedAt: now,
            })
            .where(and(eq(storeApplicationsTable.id, id), eq(storeApplicationsTable.status, 'pending')))
            .returning();

          await tx.insert(adminAuditLogsTable).values({
            id: randomUUID(),
            actorId: actorUuid,
            action:
              parsed.data.decision === 'reject'
                ? 'REJECT_STORE_APPLICATION'
                : 'REQUEST_CHANGES_STORE_APPLICATION',
            targetEntity: 'store_application',
            targetId: id,
            previousState: JSON.stringify({ status: 'pending' }),
            newState: JSON.stringify({
              status: updatedApp!.status,
              reviewNote: parsed.data.reviewNote ?? null,
            }),
          });

          return { status: 200 as const, data: { application: updatedApp, store: null } };
        }

        const [createdStore] = await tx
          .insert(storesTable)
          .values({
            slug: appRow.proposedSlug,
            name: appRow.proposedName,
            description: appRow.description,
            districtId: appRow.districtId,
            locationCity: appRow.locationCity,
            locationState: appRow.locationState,
            status: 'approved',
            createdByUserId: appRow.applicantUserId,
            reviewedByAdminId: actorUuid,
            approvedAt: now,
          })
          .returning();

        // Assign initial owner membership WITHOUT modifying global users.role
        await tx.insert(storeMembersTable).values({
          storeId: createdStore!.id,
          userId: appRow.applicantUserId,
          memberRole: 'owner',
          status: 'active',
          invitedByUserId: actorUuid,
          acceptedAt: now,
        });

        const [updatedApp] = await tx
          .update(storeApplicationsTable)
          .set({
            status: 'approved',
            reviewedByAdminId: actorUuid,
            reviewNote: parsed.data.reviewNote ?? null,
            approvedStoreId: createdStore!.id,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(and(eq(storeApplicationsTable.id, id), eq(storeApplicationsTable.status, 'pending')))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actorUuid,
          storeId: createdStore!.id,
          action: 'APPROVE_STORE_APPLICATION',
          targetEntity: 'store_application',
          targetId: id,
          previousState: JSON.stringify({ status: 'pending' }),
          newState: JSON.stringify({
            status: 'approved',
            storeId: createdStore!.id,
            ownerUserId: appRow.applicantUserId,
          }),
        });

        return { status: 200 as const, data: { application: updatedApp, store: createdStore } };
      });

      if (result.status !== 200) {
        res.status(result.status).json({
          ok: false,
          error: { code: result.code, message: result.message },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({ ok: true, data: result.data });
    } catch (err) {
      console.error('[Admin Store Application Decision Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to process store application decision.' },
      } satisfies ApiResponse<never>);
    }
  },
);

const storeStatusSchema = z
  .object({
    status: z.enum(['approved', 'suspended', 'archived']),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

adminRouter.patch(
  '/stores/:storeId/status',
  requireAuth,
  requireExactRole('platform_admin'),
  async (req: Request, res: Response) => {
    const adminUser = req.user!;
    const storeId = typeof req.params['storeId'] === 'string' ? req.params['storeId'] : '';
    if (!isValidUuid(storeId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid storeId.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = storeStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store status payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(storesTable)
          .where(eq(storesTable.id, storeId))
          .for('update');

        if (!existing) {
          return null;
        }

        const actorUuid = isValidUuid(adminUser.id)
          ? adminUser.id
          : '00000000-0000-4000-a000-000000000001';
        const now = new Date();

        const [saved] = await tx
          .update(storesTable)
          .set({
            status: parsed.data.status,
            suspensionReason:
              parsed.data.status === 'suspended' ? (parsed.data.reason ?? null) : null,
            suspendedAt: parsed.data.status === 'suspended' ? now : existing.suspendedAt,
            updatedAt: now,
          })
          .where(eq(storesTable.id, storeId))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actorUuid,
          storeId,
          action: 'UPDATE_STORE_STATUS',
          targetEntity: 'store',
          targetId: storeId,
          previousState: JSON.stringify({ status: existing.status }),
          newState: JSON.stringify({ status: parsed.data.status, reason: parsed.data.reason ?? null }),
        });

        return saved!;
      });

      if (!updated) {
        res.status(404).json({
          ok: false,
          error: { code: 'STORE_NOT_FOUND', message: 'Store not found.' },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({ ok: true, data: updated });
    } catch (err) {
      console.error('[Admin Store Status Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to update store status.' },
      } satisfies ApiResponse<never>);
    }
  },
);
