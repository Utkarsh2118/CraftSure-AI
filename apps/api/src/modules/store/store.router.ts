import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'crypto';
import type { ApiResponse } from '@craftsure/shared-types';
import { requireAuth } from '../../middleware/authenticate';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import {
  isValidStoreUuid,
  requireStoreMember,
  StoreAuthorizationError,
  verifyStoreMemberInTx,
} from '../../middleware/requireStoreMember';
import {
  db,
  storesTable,
  storeApplicationsTable,
  storeMembersTable,
  artisanStoreAuthorizationsTable,
  storeProductsTable,
  storeInventoryLedgerTable,
  productsTable,
  ordersTable,
  orderItemsTable,
  usersTable,
  adminAuditLogsTable,
} from '../../database';

export const storeRouter: Router = Router();

const storeApplicationRateLimit = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many store application requests. Please wait before trying again.',
});

const storeMutationRateLimit = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many store management requests. Please slow down.',
});

function handleStoreError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof StoreAuthorizationError) {
    res.status(err.status).json({
      ok: false,
      error: { code: err.code, message: err.message },
    } satisfies ApiResponse<never>);
    return;
  }
  const pgCode =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({
      ok: false,
      error: { code: 'CONFLICT', message: 'A conflicting record already exists.' },
    } satisfies ApiResponse<never>);
    return;
  }
  console.error('[Store API Error]', err instanceof Error ? err.message : err);
  res.status(500).json({
    ok: false,
    error: { code: 'DATABASE_ERROR', message: fallbackMessage },
  } satisfies ApiResponse<never>);
}

function toAuditTargetUuid(rawId: string): string {
  if (isValidStoreUuid(rawId)) return rawId;
  const hex = createHash('sha256').update(`order:${rawId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ── 1. Current User Store Memberships ────────────────────────────────────────

/**
 * GET /api/store/me
 * Returns active approved store memberships for the authenticated user without
 * modifying or promoting global `users.role`.
 */
storeRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  if (user.role === 'platform_admin') {
    res.json({ ok: true, data: [] });
    return;
  }

  try {
    const rows = await db
      .select({
        storeId: storesTable.id,
        slug: storesTable.slug,
        name: storesTable.name,
        description: storesTable.description,
        locationCity: storesTable.locationCity,
        locationState: storesTable.locationState,
        status: storesTable.status,
        memberRole: storeMembersTable.memberRole,
        memberStatus: storeMembersTable.status,
        acceptedAt: storeMembersTable.acceptedAt,
      })
      .from(storeMembersTable)
      .innerJoin(storesTable, eq(storeMembersTable.storeId, storesTable.id))
      .where(
        and(
          eq(storeMembersTable.userId, user.id),
          eq(storeMembersTable.status, 'active'),
          eq(storesTable.status, 'approved'),
        ),
      )
      .orderBy(desc(storesTable.createdAt));

    res.json({
      ok: true,
      data: rows.map((r) => ({
        ...r,
        acceptedAt: r.acceptedAt ? r.acceptedAt.toISOString() : null,
      })),
    });
  } catch (err) {
    handleStoreError(res, err, 'Failed to load your store memberships.');
  }
});

// ── 2. Store Applications & Onboarding ───────────────────────────────────────

const createApplicationSchema = z
  .object({
    proposedSlug: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens.'),
    proposedName: z.string().trim().min(2).max(120),
    description: z.string().trim().max(2000).default(''),
    districtId: z.string().uuid().optional(),
    locationCity: z.string().trim().min(2).max(80),
    locationState: z.string().trim().min(2).max(80).default('Uttar Pradesh'),
  })
  .strict();

storeRouter.post(
  '/applications',
  requireAuth,
  storeApplicationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    if (user.role === 'platform_admin') {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Platform administrators cannot submit store applications.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = createApplicationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store application payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const [existingStore] = await db
        .select({ id: storesTable.id })
        .from(storesTable)
        .where(eq(storesTable.slug, parsed.data.proposedSlug))
        .limit(1);

      if (existingStore) {
        res.status(409).json({
          ok: false,
          error: { code: 'SLUG_TAKEN', message: 'A store with this slug already exists.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const [existingPending] = await db
        .select({ id: storeApplicationsTable.id, proposedSlug: storeApplicationsTable.proposedSlug })
        .from(storeApplicationsTable)
        .where(
          and(
            eq(storeApplicationsTable.status, 'pending'),
            or(
              eq(storeApplicationsTable.applicantUserId, user.id),
              eq(storeApplicationsTable.proposedSlug, parsed.data.proposedSlug),
            ),
          ),
        )
        .limit(1);

      if (existingPending) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'APPLICATION_CONFLICT',
            message: 'You already have a pending store application or the slug is pending review.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const [created] = await db
        .insert(storeApplicationsTable)
        .values({
          applicantUserId: user.id,
          proposedSlug: parsed.data.proposedSlug,
          proposedName: parsed.data.proposedName,
          description: parsed.data.description,
          districtId: parsed.data.districtId ?? null,
          locationCity: parsed.data.locationCity,
          locationState: parsed.data.locationState,
          status: 'pending',
        })
        .returning();

      res.status(201).json({ ok: true, data: created });
    } catch (err) {
      handleStoreError(res, err, 'Failed to submit store application.');
    }
  },
);

storeRouter.get('/applications/mine', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  try {
    const rows = await db
      .select()
      .from(storeApplicationsTable)
      .where(eq(storeApplicationsTable.applicantUserId, user.id))
      .orderBy(desc(storeApplicationsTable.createdAt));

    res.json({ ok: true, data: rows });
  } catch (err) {
    handleStoreError(res, err, 'Failed to load your store applications.');
  }
});

// ── 3. Store Overview ────────────────────────────────────────────────────────

storeRouter.get(
  '/:storeId',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  async (req: Request, res: Response) => {
    const { storeId, memberRole } = req.storeContext!;
    try {
      const [store] = await db
        .select({
          id: storesTable.id,
          slug: storesTable.slug,
          name: storesTable.name,
          description: storesTable.description,
          districtId: storesTable.districtId,
          locationCity: storesTable.locationCity,
          locationState: storesTable.locationState,
          status: storesTable.status,
          approvedAt: storesTable.approvedAt,
          createdAt: storesTable.createdAt,
          updatedAt: storesTable.updatedAt,
        })
        .from(storesTable)
        .where(eq(storesTable.id, storeId))
        .limit(1);

      if (!store) {
        res.status(404).json({
          ok: false,
          error: { code: 'STORE_NOT_FOUND', message: 'Store not found.' },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({ ok: true, data: { ...store, memberRole } });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store details.');
    }
  },
);

// ── 4. Store-Owned Products ──────────────────────────────────────────────────

const createStoreProductSchema = z
  .object({
    title: z.string().trim().min(3).max(180),
    description: z.string().trim().max(4000).default(''),
    category: z.enum([
      'textiles_handloom',
      'metal_glass',
      'woodwork',
      'pottery_ceramics',
      'natural_fibre',
      'stone_inlay',
      'leather_craft',
      'other',
    ]),
    craftType: z.string().trim().min(2).max(100),
    craftDefinitionId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    techniques: z.array(z.string().trim().min(1)).max(20).default([]),
    materials: z.array(z.string().trim().min(1)).max(20).default([]),
    priceInPaise: z.number().int().positive().max(100_000_000),
    stockCount: z.number().int().min(0).max(100_000).default(0),
    tags: z.array(z.string().trim().min(1)).max(20).default([]),
  })
  .strict();

const updateStoreProductSchema = z
  .object({
    title: z.string().trim().min(3).max(180).optional(),
    description: z.string().trim().max(4000).optional(),
    priceInPaise: z.number().int().positive().max(100_000_000).optional(),
    stockCount: z.number().int().min(0).max(100_000).optional(),
    status: z.enum(['draft', 'out_of_stock', 'archived']).optional(),
    tags: z.array(z.string().trim().min(1)).max(20).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided.');

storeRouter.get(
  '/:storeId/products',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  async (req: Request, res: Response) => {
    const { storeId } = req.storeContext!;
    try {
      const rows = await db
        .select()
        .from(productsTable)
        .where(
          and(
            eq(productsTable.ownerType, 'store'),
            eq(productsTable.ownerStoreId, storeId),
          ),
        )
        .orderBy(desc(productsTable.updatedAt));

      res.json({ ok: true, data: rows });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store-owned products.');
    }
  },
);

storeRouter.post(
  '/:storeId/products',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const parsed = createStoreProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store product payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const created = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager'], 'share');

        const [product] = await tx
          .insert(productsTable)
          .values({
            ownerType: 'store',
            ownerStoreId: storeId,
            artisanId: null,
            title: parsed.data.title,
            description: parsed.data.description,
            category: parsed.data.category,
            craftType: parsed.data.craftType,
            craftDefinitionId: parsed.data.craftDefinitionId ?? null,
            districtId: parsed.data.districtId ?? null,
            techniques: parsed.data.techniques,
            materials: parsed.data.materials,
            isGiCraftItem: false,
            giBatchReference: null,
            priceInPaise: parsed.data.priceInPaise,
            stockCount: parsed.data.stockCount,
            status: 'draft',
            tags: parsed.data.tags,
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'CREATE_STORE_PRODUCT',
          targetEntity: 'product',
          targetId: product!.id,
          previousState: null,
          newState: JSON.stringify({ ownerType: 'store', ownerStoreId: storeId, status: 'draft' }),
        });

        return product!;
      });

      res.status(201).json({ ok: true, data: created });
    } catch (err) {
      handleStoreError(res, err, 'Failed to create store product.');
    }
  },
);

storeRouter.patch(
  '/:storeId/products/:productId',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const productId = typeof req.params['productId'] === 'string' ? req.params['productId'] : '';
    if (!isValidStoreUuid(productId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid productId.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = updateStoreProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store product update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager'], 'share');

        const [existing] = await tx
          .select()
          .from(productsTable)
          .where(eq(productsTable.id, productId))
          .for('update');

        if (!existing) {
          throw new StoreAuthorizationError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        }

        if (existing.ownerType !== 'store' || existing.ownerStoreId !== storeId) {
          throw new StoreAuthorizationError(
            403,
            'FORBIDDEN',
            'Store Admins may only modify products owned by their own store.',
          );
        }

        const [saved] = await tx
          .update(productsTable)
          .set({
            ...parsed.data,
            updatedAt: new Date(),
          })
          .where(and(eq(productsTable.id, productId), eq(productsTable.ownerStoreId, storeId)))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'UPDATE_STORE_PRODUCT',
          targetEntity: 'product',
          targetId: productId,
          previousState: JSON.stringify({ priceInPaise: existing.priceInPaise, status: existing.status }),
          newState: JSON.stringify(parsed.data),
        });

        return saved!;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      handleStoreError(res, err, 'Failed to update store product.');
    }
  },
);

// ── 5. Store Listings (Option C Hybrid Marketplace) ──────────────────────────

const createListingSchema = z
  .object({
    productId: z.string().uuid(),
    authorizationId: z.string().uuid().optional(),
    storePriceInPaise: z.number().int().positive().max(100_000_000),
    stockCount: z.number().int().min(0).max(100_000).default(0),
    sku: z.string().trim().max(64).optional(),
    listingStatus: z.enum(['draft', 'active']).default('draft'),
  })
  .strict();

const updateListingSchema = z
  .object({
    listingStatus: z.enum(['draft', 'active', 'paused', 'out_of_stock', 'archived']).optional(),
    storePriceInPaise: z.number().int().positive().max(100_000_000).optional(),
    sku: z.string().trim().max(64).nullable().optional(),
    isFeatured: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided.');

storeRouter.get(
  '/:storeId/listings',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  async (req: Request, res: Response) => {
    const { storeId } = req.storeContext!;
    try {
      const rows = await db
        .select({
          listing: storeProductsTable,
          productTitle: productsTable.title,
          productOwnerType: productsTable.ownerType,
          productStatus: productsTable.status,
          productArtisanId: productsTable.artisanId,
        })
        .from(storeProductsTable)
        .innerJoin(productsTable, eq(storeProductsTable.productId, productsTable.id))
        .where(eq(storeProductsTable.storeId, storeId))
        .orderBy(desc(storeProductsTable.updatedAt));

      res.json({
        ok: true,
        data: rows.map((r) => ({
          ...r.listing,
          productTitle: r.productTitle,
          productOwnerType: r.productOwnerType,
          productStatus: r.productStatus,
          productArtisanId: r.productArtisanId,
        })),
      });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store listings.');
    }
  },
);

storeRouter.post(
  '/:storeId/listings',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const parsed = createListingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store listing payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const created = await db.transaction(async (tx) => {
        // Canonical lock order: stores (FOR SHARE) -> store_members (FOR SHARE)
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager'], 'share');

        // Lock authorization BEFORE products (canonical tier 3 -> tier 4)
        let authRow:
          | {
              id: string;
              artisanId: string;
              storeId: string;
              productId: string | null;
              status: string;
              artisanConsentedAt: Date | null;
              artisanConsentActorId: string | null;
              expiresAt: Date | null;
            }
          | undefined;

        if (parsed.data.authorizationId) {
          const [foundAuth] = await tx
            .select()
            .from(artisanStoreAuthorizationsTable)
            .where(eq(artisanStoreAuthorizationsTable.id, parsed.data.authorizationId))
            .for('share');
          authRow = foundAuth;
        }

        const [product] = await tx
          .select()
          .from(productsTable)
          .where(eq(productsTable.id, parsed.data.productId))
          .for('share');

        if (!product) {
          throw new StoreAuthorizationError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        }

        if (product.ownerType === 'legacy_unowned') {
          throw new StoreAuthorizationError(
            403,
            'FORBIDDEN',
            'Legacy unowned products cannot be claimed or listed by stores.',
          );
        }

        if (product.ownerType === 'store') {
          if (product.ownerStoreId !== storeId) {
            throw new StoreAuthorizationError(
              403,
              'FORBIDDEN',
              'Cannot list a product owned by another store.',
            );
          }
          if (parsed.data.authorizationId) {
            throw new StoreAuthorizationError(
              400,
              'VALIDATION_ERROR',
              'Store-owned products must not specify an artisan authorizationId.',
            );
          }
        } else if (product.ownerType === 'artisan') {
          if (!parsed.data.authorizationId || !authRow) {
            throw new StoreAuthorizationError(
              403,
              'AUTHORIZATION_REQUIRED',
              'Listing an artisan-owned product requires a valid artisan authorization.',
            );
          }
          if (authRow.storeId !== storeId || authRow.artisanId !== product.artisanId) {
            throw new StoreAuthorizationError(
              403,
              'FORBIDDEN',
              'Authorization does not match this store or product artisan.',
            );
          }
          if (authRow.productId && authRow.productId !== product.id) {
            throw new StoreAuthorizationError(
              403,
              'AUTHORIZATION_SCOPE_MISMATCH',
              'Product-specific artisan authorization does not cover this product.',
            );
          }
          if (
            authRow.status !== 'active' ||
            !authRow.artisanConsentedAt ||
            !authRow.artisanConsentActorId ||
            (authRow.expiresAt && authRow.expiresAt.getTime() <= Date.now())
          ) {
            throw new StoreAuthorizationError(
              403,
              'AUTHORIZATION_INACTIVE',
              'Artisan authorization is not active or has expired.',
            );
          }
        }

        const [listing] = await tx
          .insert(storeProductsTable)
          .values({
            storeId,
            productId: product.id,
            authorizationId: product.ownerType === 'artisan' ? parsed.data.authorizationId! : null,
            listingStatus: parsed.data.listingStatus,
            storePriceInPaise: parsed.data.storePriceInPaise,
            stockCount: parsed.data.stockCount,
            sku: parsed.data.sku ?? null,
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'CREATE_STORE_LISTING',
          targetEntity: 'store_product',
          targetId: listing!.id,
          previousState: null,
          newState: JSON.stringify({
            productId: product.id,
            ownerType: product.ownerType,
            listingStatus: parsed.data.listingStatus,
          }),
        });

        return listing!;
      });

      res.status(201).json({ ok: true, data: created });
    } catch (err) {
      handleStoreError(res, err, 'Failed to create store listing.');
    }
  },
);

storeRouter.patch(
  '/:storeId/listings/:listingId',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const listingId = typeof req.params['listingId'] === 'string' ? req.params['listingId'] : '';
    if (!isValidStoreUuid(listingId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid listingId.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = updateListingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store listing update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager'], 'share');

        // Unlocked pre-read to discover authorizationId & productId for canonical lock ordering
        const [meta] = await tx
          .select({
            id: storeProductsTable.id,
            storeId: storeProductsTable.storeId,
            productId: storeProductsTable.productId,
            authorizationId: storeProductsTable.authorizationId,
          })
          .from(storeProductsTable)
          .where(eq(storeProductsTable.id, listingId));

        if (!meta) {
          throw new StoreAuthorizationError(404, 'LISTING_NOT_FOUND', 'Store listing not found.');
        }
        if (meta.storeId !== storeId) {
          throw new StoreAuthorizationError(403, 'FORBIDDEN', 'Cross-store listing access denied.');
        }

        let authRow:
          | {
              status: string;
              artisanConsentedAt: Date | null;
              artisanConsentActorId: string | null;
              expiresAt: Date | null;
              productId: string | null;
            }
          | undefined;

        if (meta.authorizationId) {
          const [foundAuth] = await tx
            .select()
            .from(artisanStoreAuthorizationsTable)
            .where(eq(artisanStoreAuthorizationsTable.id, meta.authorizationId))
            .for('share');
          authRow = foundAuth;
        }

        const [product] = await tx
          .select({ id: productsTable.id, ownerType: productsTable.ownerType })
          .from(productsTable)
          .where(eq(productsTable.id, meta.productId))
          .for('share');

        const [listing] = await tx
          .select()
          .from(storeProductsTable)
          .where(and(eq(storeProductsTable.id, listingId), eq(storeProductsTable.storeId, storeId)))
          .for('update');

        if (!listing || !product) {
          throw new StoreAuthorizationError(404, 'LISTING_NOT_FOUND', 'Store listing not found.');
        }

        if (parsed.data.listingStatus === 'active' && product.ownerType === 'artisan') {
          if (
            !authRow ||
            authRow.status !== 'active' ||
            !authRow.artisanConsentedAt ||
            !authRow.artisanConsentActorId ||
            (authRow.expiresAt && authRow.expiresAt.getTime() <= Date.now()) ||
            (authRow.productId && authRow.productId !== product.id)
          ) {
            throw new StoreAuthorizationError(
              403,
              'AUTHORIZATION_INACTIVE',
              'Cannot activate listing because artisan authorization is revoked, expired, or invalid.',
            );
          }
        }

        const [saved] = await tx
          .update(storeProductsTable)
          .set({
            ...parsed.data,
            updatedAt: new Date(),
          })
          .where(and(eq(storeProductsTable.id, listingId), eq(storeProductsTable.storeId, storeId)))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'UPDATE_STORE_LISTING',
          targetEntity: 'store_product',
          targetId: listingId,
          previousState: JSON.stringify({
            listingStatus: listing.listingStatus,
            storePriceInPaise: listing.storePriceInPaise,
          }),
          newState: JSON.stringify(parsed.data),
        });

        return saved!;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      handleStoreError(res, err, 'Failed to update store listing.');
    }
  },
);

// ── 6. Store Inventory Ledger Operations ─────────────────────────────────────

const inventoryAdjustmentSchema = z
  .object({
    delta: z.number().int().refine((n) => n !== 0, 'Delta must be non-zero.'),
    reason: z.enum(['manual_adjustment', 'restock', 'initial_stock']),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();

storeRouter.patch(
  '/:storeId/inventory/:listingId',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const listingId = typeof req.params['listingId'] === 'string' ? req.params['listingId'] : '';
    if (!isValidStoreUuid(listingId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid listingId.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = inventoryAdjustmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid inventory adjustment payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager', 'staff'], 'share');

        const [existingLedger] = await tx
          .select({ id: storeInventoryLedgerTable.id })
          .from(storeInventoryLedgerTable)
          .where(eq(storeInventoryLedgerTable.idempotencyKey, parsed.data.idempotencyKey))
          .limit(1);

        if (existingLedger) {
          throw new StoreAuthorizationError(
            409,
            'DUPLICATE_IDEMPOTENCY_KEY',
            'This inventory adjustment has already been processed.',
          );
        }

        const [listing] = await tx
          .select()
          .from(storeProductsTable)
          .where(eq(storeProductsTable.id, listingId))
          .for('update');

        if (!listing) {
          throw new StoreAuthorizationError(404, 'LISTING_NOT_FOUND', 'Store listing not found.');
        }
        if (listing.storeId !== storeId) {
          throw new StoreAuthorizationError(403, 'FORBIDDEN', 'Cross-store inventory adjustment denied.');
        }

        const previousStock = listing.stockCount;
        const newStock = previousStock + parsed.data.delta;
        if (newStock < 0) {
          throw new StoreAuthorizationError(
            400,
            'NEGATIVE_STOCK_NOT_ALLOWED',
            'Inventory stock cannot become negative.',
          );
        }

        const [updatedListing] = await tx
          .update(storeProductsTable)
          .set({
            stockCount: newStock,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(storeProductsTable.id, listingId),
              eq(storeProductsTable.storeId, storeId),
              sql`${storeProductsTable.stockCount} + ${parsed.data.delta} >= 0`,
            ),
          )
          .returning();

        if (!updatedListing) {
          throw new StoreAuthorizationError(
            409,
            'CONFLICT',
            'Inventory state changed concurrently.',
          );
        }

        const [ledgerEntry] = await tx
          .insert(storeInventoryLedgerTable)
          .values({
            storeProductId: listingId,
            storeId,
            actorUserId: user.id,
            delta: parsed.data.delta,
            previousStock,
            newStock,
            reason: parsed.data.reason,
            idempotencyKey: parsed.data.idempotencyKey,
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'ADJUST_STORE_INVENTORY',
          targetEntity: 'store_product',
          targetId: listingId,
          previousState: JSON.stringify({ stockCount: previousStock }),
          newState: JSON.stringify({
            stockCount: newStock,
            delta: parsed.data.delta,
            reason: parsed.data.reason,
          }),
        });

        return { listing: updatedListing, ledger: ledgerEntry };
      });

      res.json({ ok: true, data: result });
    } catch (err) {
      handleStoreError(res, err, 'Failed to adjust store inventory.');
    }
  },
);

// ── 7. Store-Safe Orders & Fulfillment ───────────────────────────────────────

storeRouter.get(
  '/:storeId/orders',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  async (req: Request, res: Response) => {
    const { storeId } = req.storeContext!;
    try {
      const storeItemRows = await db
        .select({
          itemId: orderItemsTable.id,
          orderId: orderItemsTable.orderId,
          productId: orderItemsTable.productId,
          storeProductId: orderItemsTable.storeProductId,
          quantity: orderItemsTable.quantity,
          snapshotPriceInPaise: orderItemsTable.snapshotPriceInPaise,
          snapshotLineSubtotalInPaise: orderItemsTable.snapshotLineSubtotalInPaise,
          snapshotTitle: orderItemsTable.snapshotTitle,
          snapshotImageUrl: orderItemsTable.snapshotImageUrl,
          snapshotOwnerType: orderItemsTable.snapshotOwnerType,
          fulfillmentStatus: orderItemsTable.fulfillmentStatus,
          orderStatus: ordersTable.status,
          paymentMethod: ordersTable.paymentMethod,
          paymentStatus: ordersTable.paymentStatus,
          buyerName: ordersTable.buyerName,
          shippingCity: ordersTable.shippingCity,
          shippingState: ordersTable.shippingState,
          shippingPincode: ordersTable.shippingPincode,
          shippingCountry: ordersTable.shippingCountry,
          orderCreatedAt: ordersTable.createdAt,
          orderUpdatedAt: ordersTable.updatedAt,
        })
        .from(orderItemsTable)
        .innerJoin(ordersTable, eq(orderItemsTable.orderId, ordersTable.id))
        .where(eq(orderItemsTable.storeId, storeId))
        .orderBy(desc(ordersTable.createdAt));

      const orderIds = Array.from(new Set(storeItemRows.map((r) => r.orderId)));
      const otherStoreOrders = new Set<string>();
      if (orderIds.length > 0) {
        const otherRows = await db
          .select({ orderId: orderItemsTable.orderId })
          .from(orderItemsTable)
          .where(
            and(
              inArray(orderItemsTable.orderId, orderIds),
              or(isNull(orderItemsTable.storeId), ne(orderItemsTable.storeId, storeId)),
            ),
          );
        for (const r of otherRows) {
          otherStoreOrders.add(r.orderId);
        }
      }

      const grouped = new Map<
        string,
        {
          id: string;
          orderStatus: string;
          paymentMethod: string;
          paymentStatus: string;
          shippingDestination: {
            recipientName: string;
            city: string;
            state: string;
            pincode: string;
            country: string;
          };
          storeSubtotalInPaise: number;
          isMultiStoreOrder: boolean;
          lineItems: Array<{
            id: string;
            productId: string | null;
            storeProductId: string | null;
            quantity: number;
            snapshotPriceInPaise: number;
            snapshotLineSubtotalInPaise: number;
            snapshotTitle: string;
            snapshotImageUrl: string | null;
            snapshotOwnerType: string | null;
            fulfillmentStatus: string;
          }>;
          createdAt: string;
          updatedAt: string;
        }
      >();

      for (const row of storeItemRows) {
        const lineSubtotal =
          row.snapshotLineSubtotalInPaise ?? row.quantity * row.snapshotPriceInPaise;
        const existing = grouped.get(row.orderId);
        const itemDto = {
          id: row.itemId,
          productId: row.productId,
          storeProductId: row.storeProductId,
          quantity: row.quantity,
          snapshotPriceInPaise: row.snapshotPriceInPaise,
          snapshotLineSubtotalInPaise: lineSubtotal,
          snapshotTitle: row.snapshotTitle,
          snapshotImageUrl: row.snapshotImageUrl,
          snapshotOwnerType: row.snapshotOwnerType,
          fulfillmentStatus: row.fulfillmentStatus,
        };
        if (existing) {
          existing.lineItems.push(itemDto);
          existing.storeSubtotalInPaise += lineSubtotal;
        } else {
          grouped.set(row.orderId, {
            id: row.orderId,
            orderStatus: row.orderStatus,
            paymentMethod: row.paymentMethod,
            paymentStatus: row.paymentStatus,
            shippingDestination: {
              recipientName: row.buyerName,
              city: row.shippingCity,
              state: row.shippingState,
              pincode: row.shippingPincode,
              country: row.shippingCountry,
            },
            storeSubtotalInPaise: lineSubtotal,
            isMultiStoreOrder: otherStoreOrders.has(row.orderId),
            lineItems: [itemDto],
            createdAt: row.orderCreatedAt.toISOString(),
            updatedAt: row.orderUpdatedAt.toISOString(),
          });
        }
      }

      res.json({ ok: true, data: Array.from(grouped.values()) });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store orders.');
    }
  },
);

const fulfillSchema = z.object({ status: z.enum(['shipped']) }).strict();

storeRouter.patch(
  '/:storeId/orders/:orderId/fulfill',
  requireAuth,
  requireStoreMember(['owner', 'manager', 'staff']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { storeId } = req.storeContext!;
    const orderId = typeof req.params['orderId'] === 'string' ? req.params['orderId'] : '';
    const parsed = fulfillSchema.safeParse(req.body);
    if (!parsed.success || !orderId) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid store fulfillment payload.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updatedItems = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, user.id, ['owner', 'manager', 'staff'], 'share');

        const [order] = await tx
          .select({
            id: ordersTable.id,
            status: ordersTable.status,
            paymentMethod: ordersTable.paymentMethod,
            paymentStatus: ordersTable.paymentStatus,
          })
          .from(ordersTable)
          .where(eq(ordersTable.id, orderId))
          .for('share');

        if (!order) {
          throw new StoreAuthorizationError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }

        if (order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') {
          throw new StoreAuthorizationError(
            400,
            'PAYMENT_REQUIRED',
            'Online orders cannot be shipped before payment is paid.',
          );
        }

        const items = await tx
          .select()
          .from(orderItemsTable)
          .where(and(eq(orderItemsTable.orderId, orderId), eq(orderItemsTable.storeId, storeId)))
          .for('update');

        if (items.length === 0) {
          throw new StoreAuthorizationError(
            403,
            'FORBIDDEN',
            'This order contains no items belonging to your store.',
          );
        }

        const eligibleIds = items
          .filter((i) => i.fulfillmentStatus === 'confirmed')
          .map((i) => i.id);

        if (eligibleIds.length === 0) {
          throw new StoreAuthorizationError(
            409,
            'INVALID_ORDER_STATE',
            'No confirmed store items are eligible for shipment.',
          );
        }

        const now = new Date();
        const saved = await tx
          .update(orderItemsTable)
          .set({ fulfillmentStatus: 'shipped', shippedAt: now })
          .where(
            and(
              inArray(orderItemsTable.id, eligibleIds),
              eq(orderItemsTable.storeId, storeId),
              eq(orderItemsTable.fulfillmentStatus, 'confirmed'),
            ),
          )
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: user.id,
          storeId,
          action: 'STORE_SHIP_ORDER_ITEMS',
          targetEntity: 'order',
          targetId: toAuditTargetUuid(orderId),
          previousState: JSON.stringify({ orderId, fulfillmentStatus: 'confirmed' }),
          newState: JSON.stringify({ orderId, fulfillmentStatus: 'shipped', itemIds: eligibleIds }),
        });

        return saved;
      });

      res.json({ ok: true, data: updatedItems });
    } catch (err) {
      handleStoreError(res, err, 'Failed to fulfill store order items.');
    }
  },
);

// ── 8. Store Members, Settings & Authorizations ──────────────────────────────

storeRouter.get(
  '/:storeId/members',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  async (req: Request, res: Response) => {
    const { storeId } = req.storeContext!;
    try {
      const rows = await db
        .select({
          id: storeMembersTable.id,
          userId: storeMembersTable.userId,
          displayName: usersTable.displayName,
          memberRole: storeMembersTable.memberRole,
          status: storeMembersTable.status,
          acceptedAt: storeMembersTable.acceptedAt,
          createdAt: storeMembersTable.createdAt,
        })
        .from(storeMembersTable)
        .innerJoin(usersTable, eq(storeMembersTable.userId, usersTable.id))
        .where(eq(storeMembersTable.storeId, storeId))
        .orderBy(desc(storeMembersTable.createdAt));

      res.json({ ok: true, data: rows });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store members.');
    }
  },
);

const addMemberSchema = z
  .object({
    userId: z.string().uuid(),
    memberRole: z.enum(['manager', 'staff']),
  })
  .strict();

const updateMemberSchema = z
  .object({
    memberRole: z.enum(['owner', 'manager', 'staff']).optional(),
    status: z.enum(['active', 'inactive', 'revoked']).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided.');

storeRouter.post(
  '/:storeId/members',
  requireAuth,
  requireStoreMember(['owner']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const actor = req.user!;
    const { storeId } = req.storeContext!;
    const parsed = addMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store member payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const created = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, actor.id, ['owner'], 'update');

        const [targetUser] = await tx
          .select({ id: usersTable.id })
          .from(usersTable)
          .where(eq(usersTable.id, parsed.data.userId));
        if (!targetUser) {
          throw new StoreAuthorizationError(404, 'USER_NOT_FOUND', 'Target user not found.');
        }

        const [member] = await tx
          .insert(storeMembersTable)
          .values({
            storeId,
            userId: parsed.data.userId,
            memberRole: parsed.data.memberRole,
            status: 'active',
            invitedByUserId: actor.id,
            acceptedAt: new Date(),
          })
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actor.id,
          storeId,
          action: 'ADD_STORE_MEMBER',
          targetEntity: 'store_member',
          targetId: member!.id,
          previousState: null,
          newState: JSON.stringify({
            userId: parsed.data.userId,
            memberRole: parsed.data.memberRole,
            status: 'active',
          }),
        });

        return member!;
      });

      res.status(201).json({ ok: true, data: created });
    } catch (err) {
      handleStoreError(res, err, 'Failed to add store member.');
    }
  },
);

storeRouter.patch(
  '/:storeId/members/:memberId',
  requireAuth,
  requireStoreMember(['owner']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const actor = req.user!;
    const { storeId } = req.storeContext!;
    const memberId = typeof req.params['memberId'] === 'string' ? req.params['memberId'] : '';
    if (!isValidStoreUuid(memberId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid memberId.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store member update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, actor.id, ['owner'], 'update');

        const allMembers = await tx
          .select()
          .from(storeMembersTable)
          .where(eq(storeMembersTable.storeId, storeId))
          .for('update');

        const target = allMembers.find((m) => m.id === memberId);
        if (!target) {
          throw new StoreAuthorizationError(404, 'MEMBER_NOT_FOUND', 'Store member not found.');
        }

        const nextRole = parsed.data.memberRole ?? target.memberRole;
        const nextStatus = parsed.data.status ?? target.status;

        const activeOwnersAfter = allMembers.filter((m) => {
          const r = m.id === memberId ? nextRole : m.memberRole;
          const s = m.id === memberId ? nextStatus : m.status;
          return r === 'owner' && s === 'active';
        });

        if (activeOwnersAfter.length === 0) {
          throw new StoreAuthorizationError(
            409,
            'LAST_OWNER_REQUIRED',
            'A store must retain at least one active owner.',
          );
        }

        const [saved] = await tx
          .update(storeMembersTable)
          .set({
            memberRole: nextRole,
            status: nextStatus,
            revokedAt: nextStatus === 'revoked' ? new Date() : target.revokedAt,
            updatedAt: new Date(),
          })
          .where(and(eq(storeMembersTable.id, memberId), eq(storeMembersTable.storeId, storeId)))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actor.id,
          storeId,
          action: 'UPDATE_STORE_MEMBER',
          targetEntity: 'store_member',
          targetId: memberId,
          previousState: JSON.stringify({
            memberRole: target.memberRole,
            status: target.status,
          }),
          newState: JSON.stringify({ memberRole: nextRole, status: nextStatus }),
        });

        return saved!;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      handleStoreError(res, err, 'Failed to update store member.');
    }
  },
);

const updateSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    locationCity: z.string().trim().min(2).max(80).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one setting must be provided.');

storeRouter.patch(
  '/:storeId/settings',
  requireAuth,
  requireStoreMember(['owner']),
  storeMutationRateLimit,
  async (req: Request, res: Response) => {
    const actor = req.user!;
    const { storeId } = req.storeContext!;
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid store settings payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const updated = await db.transaction(async (tx) => {
        await verifyStoreMemberInTx(tx, storeId, actor.id, ['owner'], 'update');

        const [saved] = await tx
          .update(storesTable)
          .set({ ...parsed.data, updatedAt: new Date() })
          .where(eq(storesTable.id, storeId))
          .returning();

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: actor.id,
          storeId,
          action: 'UPDATE_STORE_SETTINGS',
          targetEntity: 'store',
          targetId: storeId,
          previousState: null,
          newState: JSON.stringify(parsed.data),
        });

        return saved!;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      handleStoreError(res, err, 'Failed to update store settings.');
    }
  },
);

storeRouter.get(
  '/:storeId/authorizations',
  requireAuth,
  requireStoreMember(['owner', 'manager']),
  async (req: Request, res: Response) => {
    const { storeId } = req.storeContext!;
    try {
      const rows = await db
        .select({
          id: artisanStoreAuthorizationsTable.id,
          storeId: artisanStoreAuthorizationsTable.storeId,
          artisanId: artisanStoreAuthorizationsTable.artisanId,
          productId: artisanStoreAuthorizationsTable.productId,
          status: artisanStoreAuthorizationsTable.status,
          expiresAt: artisanStoreAuthorizationsTable.expiresAt,
          createdAt: artisanStoreAuthorizationsTable.createdAt,
          updatedAt: artisanStoreAuthorizationsTable.updatedAt,
        })
        .from(artisanStoreAuthorizationsTable)
        .where(eq(artisanStoreAuthorizationsTable.storeId, storeId))
        .orderBy(desc(artisanStoreAuthorizationsTable.updatedAt));

      res.json({ ok: true, data: rows });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load store authorizations.');
    }
  },
);
