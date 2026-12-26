import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import type { ApiResponse } from '@craftsure/shared-types';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import {
  isValidStoreUuid,
  StoreAuthorizationError,
} from '../../middleware/requireStoreMember';
import {
  db,
  artisanProfilesTable,
  artisanStoreAuthorizationsTable,
  storesTable,
  productsTable,
  storeProductsTable,
  adminAuditLogsTable,
} from '../../database';

export const storeAuthorizationsRouter: Router = Router();

const authConsentRateLimit = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many authorization requests. Please wait before trying again.',
});

const grantSchema = z
  .object({
    storeId: z.string().uuid(),
    productId: z.string().uuid().optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

const consentSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

const revokeSchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

storeAuthorizationsRouter.get(
  '/',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    try {
      const [artisan] = await db
        .select({ id: artisanProfilesTable.id, approvalStatus: artisanProfilesTable.approvalStatus })
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.userId, user.id))
        .limit(1);

      if (!artisan || artisan.approvalStatus !== 'approved') {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'An approved artisan profile is required.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const rows = await db
        .select()
        .from(artisanStoreAuthorizationsTable)
        .where(eq(artisanStoreAuthorizationsTable.artisanId, artisan.id))
        .orderBy(desc(artisanStoreAuthorizationsTable.updatedAt));

      res.json({ ok: true, data: rows });
    } catch (err) {
      console.error('[Artisan Authorizations Query Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load store authorizations.' },
      } satisfies ApiResponse<never>);
    }
  },
);

storeAuthorizationsRouter.post(
  '/',
  requireAuth,
  requireExactRole('artisan'),
  authConsentRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const parsed = grantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store authorization payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const created = await db.transaction(async (tx) => {
        const [artisan] = await tx
          .select({ id: artisanProfilesTable.id, approvalStatus: artisanProfilesTable.approvalStatus })
          .from(artisanProfilesTable)
          .where(eq(artisanProfilesTable.userId, user.id))
          .limit(1);

        if (!artisan || artisan.approvalStatus !== 'approved') {
          throw new StoreAuthorizationError(
            403,
            'FORBIDDEN',
            'Only approved artisans can authorize stores.',
          );
        }

        const [store] = await tx
          .select({ id: storesTable.id, status: storesTable.status })
          .from(storesTable)
          .where(eq(storesTable.id, parsed.data.storeId))
          .for('share');

        if (!store || store.status !== 'approved') {
          throw new StoreAuthorizationError(
            404,
            'STORE_NOT_FOUND',
            'Approved store not found.',
          );
        }

        if (parsed.data.productId) {
          const [product] = await tx
            .select({ id: productsTable.id, artisanId: productsTable.artisanId })
            .from(productsTable)
            .where(eq(productsTable.id, parsed.data.productId))
            .for('share');

          if (!product || product.artisanId !== artisan.id) {
            throw new StoreAuthorizationError(
              403,
              'FORBIDDEN',
              'You can only authorize stores for your own products.',
            );
          }
        }

        const [inserted] = await tx
          .insert(artisanStoreAuthorizationsTable)
          .values({
            artisanId: artisan.id,
            storeId: parsed.data.storeId,
            productId: parsed.data.productId ?? null,
            status: 'active',
            initiatedByRole: 'artisan',
            artisanConsentedAt: new Date(),
            artisanConsentActorId: user.id,
            expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId: parsed.data.storeId,
          action: 'ARTISAN_AUTHORIZE_STORE',
          targetEntity: 'artisan_store_authorization',
          targetId: inserted!.id,
          previousState: null,
          newState: JSON.stringify({
            artisanId: artisan.id,
            storeId: parsed.data.storeId,
            productId: parsed.data.productId ?? null,
            status: 'active',
          }),
        });

        return inserted!;
      });

      res.status(201).json({ ok: true, data: created });
    } catch (err) {
      if (err instanceof StoreAuthorizationError) {
        res.status(err.status).json({
          ok: false,
          error: { code: err.code, message: err.message },
        } satisfies ApiResponse<never>);
        return;
      }
      console.error('[Artisan Authorize Store Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to create store authorization.' },
      } satisfies ApiResponse<never>);
    }
  },
);

storeAuthorizationsRouter.post(
  '/:id/consent',
  requireAuth,
  requireExactRole('artisan'),
  authConsentRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidStoreUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid authorization ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = consentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid consent payload.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        const [artisan] = await tx
          .select({ id: artisanProfilesTable.id, approvalStatus: artisanProfilesTable.approvalStatus })
          .from(artisanProfilesTable)
          .where(eq(artisanProfilesTable.userId, user.id))
          .limit(1);

        if (!artisan || artisan.approvalStatus !== 'approved') {
          throw new StoreAuthorizationError(403, 'FORBIDDEN', 'Approved artisan profile required.');
        }

        const [authRow] = await tx
          .select()
          .from(artisanStoreAuthorizationsTable)
          .where(eq(artisanStoreAuthorizationsTable.id, id))
          .for('update');

        if (!authRow) {
          throw new StoreAuthorizationError(404, 'NOT_FOUND', 'Authorization request not found.');
        }
        if (authRow.artisanId !== artisan.id) {
          throw new StoreAuthorizationError(
            403,
            'FORBIDDEN',
            'Only the owning artisan can consent to this authorization.',
          );
        }
        if (authRow.status !== 'pending_artisan_consent') {
          throw new StoreAuthorizationError(
            409,
            'INVALID_STATE',
            'Authorization is no longer pending artisan consent.',
          );
        }

        const nextStatus = parsed.data.decision === 'approve' ? 'active' : 'rejected';
        const [saved] = await tx
          .update(artisanStoreAuthorizationsTable)
          .set({
            status: nextStatus,
            artisanConsentedAt: parsed.data.decision === 'approve' ? new Date() : null,
            artisanConsentActorId: parsed.data.decision === 'approve' ? user.id : null,
            expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : authRow.expiresAt,
            updatedAt: new Date(),
          })
          .where(eq(artisanStoreAuthorizationsTable.id, id))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId: authRow.storeId,
          action: 'ARTISAN_CONSENT_STORE_AUTHORIZATION',
          targetEntity: 'artisan_store_authorization',
          targetId: id,
          previousState: JSON.stringify({ status: authRow.status }),
          newState: JSON.stringify({ status: nextStatus }),
        });

        return saved!;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      if (err instanceof StoreAuthorizationError) {
        res.status(err.status).json({
          ok: false,
          error: { code: err.code, message: err.message },
        } satisfies ApiResponse<never>);
        return;
      }
      console.error('[Artisan Consent Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to record artisan consent.' },
      } satisfies ApiResponse<never>);
    }
  },
);

storeAuthorizationsRouter.post(
  '/:id/revoke',
  requireAuth,
  requireExactRole('artisan'),
  authConsentRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidStoreUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid authorization ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = revokeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid revocation payload.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const revoked = await db.transaction(async (tx) => {
        const [artisan] = await tx
          .select({ id: artisanProfilesTable.id })
          .from(artisanProfilesTable)
          .where(eq(artisanProfilesTable.userId, user.id))
          .limit(1);

        if (!artisan) {
          throw new StoreAuthorizationError(403, 'FORBIDDEN', 'Artisan profile required.');
        }

        // Canonical lock order: artisan_store_authorizations (FOR UPDATE) -> store_products (FOR UPDATE)
        const [authRow] = await tx
          .select()
          .from(artisanStoreAuthorizationsTable)
          .where(eq(artisanStoreAuthorizationsTable.id, id))
          .for('update');

        if (!authRow) {
          throw new StoreAuthorizationError(404, 'NOT_FOUND', 'Authorization not found.');
        }
        if (authRow.artisanId !== artisan.id) {
          throw new StoreAuthorizationError(403, 'FORBIDDEN', 'Cannot revoke another artisan authorization.');
        }

        const [saved] = await tx
          .update(artisanStoreAuthorizationsTable)
          .set({
            status: 'revoked',
            revokedAt: new Date(),
            revocationReason: parsed.data.reason ?? null,
            updatedAt: new Date(),
          })
          .where(eq(artisanStoreAuthorizationsTable.id, id))
          .returning();

        // Pause all linked active/draft store_products atomically
        await tx
          .update(storeProductsTable)
          .set({ listingStatus: 'paused', updatedAt: new Date() })
          .where(
            and(
              eq(storeProductsTable.authorizationId, id),
              eq(storeProductsTable.listingStatus, 'active'),
            ),
          );

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId: authRow.storeId,
          action: 'ARTISAN_REVOKE_STORE_AUTHORIZATION',
          targetEntity: 'artisan_store_authorization',
          targetId: id,
          previousState: JSON.stringify({ status: authRow.status }),
          newState: JSON.stringify({ status: 'revoked', reason: parsed.data.reason ?? null }),
        });

        return saved!;
      });

      res.json({ ok: true, data: revoked });
    } catch (err) {
      if (err instanceof StoreAuthorizationError) {
        res.status(err.status).json({
          ok: false,
          error: { code: err.code, message: err.message },
        } satisfies ApiResponse<never>);
        return;
      }
      console.error('[Artisan Revoke Authorization Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to revoke store authorization.' },
      } satisfies ApiResponse<never>);
    }
  },
);
