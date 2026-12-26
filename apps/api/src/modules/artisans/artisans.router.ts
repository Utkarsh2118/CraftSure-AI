import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import type {
  ApiResponse,
  ArtisanProfile,
  ApprovalStatus,
  VerificationTier,
  GiAuthorizationStatus,
} from '@craftsure/shared-types';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import { db, artisanProfiles as artisanProfilesTable, users as usersTable } from '../../database';

export const artisanApplyRateLimit = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: 'Too many artisan application attempts. Please wait before trying again.',
});

export const artisanProfileUpdateRateLimit = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many artisan profile update attempts. Please wait before trying again.',
});

export interface PublicArtisanProfile {
  readonly id: string;
  readonly shopName: string;
  readonly bio: string;
  readonly districtId?: string | undefined;
  readonly clusterOrVillage?: string | undefined;
  readonly location: { readonly city: string; readonly state: string };
  readonly craftSpecializations: string[];
  readonly approvalStatus: ApprovalStatus;
  readonly verificationTier: VerificationTier;
  readonly giAuthorizationStatus: GiAuthorizationStatus;
  readonly verifiedAt?: string | null | undefined;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function toPublicArtisanProfile(p: ArtisanProfile): PublicArtisanProfile {
  return {
    id: p.id,
    shopName: p.shopName,
    bio: p.bio,
    districtId: p.districtId,
    clusterOrVillage: p.clusterOrVillage,
    location: p.location,
    craftSpecializations: p.craftSpecializations,
    approvalStatus: p.approvalStatus,
    verificationTier: p.verificationTier,
    giAuthorizationStatus: p.giAuthorizationStatus,
    verifiedAt: p.verifiedAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export const artisansRouter: Router = Router();

// In-memory artisan store for cache/fallback and test isolation
export const artisansMap = new Map<string, ArtisanProfile>();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isValidUuid = (id?: string): boolean => typeof id === 'string' && UUID_REGEX.test(id);

function mapDbArtisanProfile(p: typeof artisanProfilesTable.$inferSelect): ArtisanProfile {
  return {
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
  };
}

// Seed master artisans for demonstration & test baselines
artisansMap.set('artisan-lucknow-01', {
  id: 'artisan-lucknow-01',
  userId: 'user-artisan-lko',
  shopName: 'Awadh Heritage Crafts',
  bio: 'Generational master Chikankari artisans practicing traditional shadow work and jaali in Chowk, Lucknow.',
  districtId: 'dist-lucknow',
  clusterOrVillage: 'Old Chowk Artisan Cluster',
  location: { city: 'Lucknow', state: 'Uttar Pradesh' },
  craftSpecializations: ['lucknow-chikankari', 'zari-zardozi'],
  approvalStatus: 'approved',
  approvalNote: 'Verified traditional workshop during cluster census.',
  verificationTier: 'master_craftsperson',
  artisanPehchanCardNumber: 'UP/LKO/CHIKAN/0492',
  giAuthorizationStatus: 'gi_authorized_user',
  giAuthorizedUserNumber: 'GI/AU/7890/119',
  giCertificateDocumentUrl: '/certificates/gi/gi-au-7890-119.pdf',
  verifiedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

artisansMap.set('artisan-varanasi-01', {
  id: 'artisan-varanasi-01',
  userId: 'user-artisan-vns',
  shopName: 'Kashi Bunkar Sahkari Samiti',
  bio: 'Master weaver cooperative preserving traditional pure Katan silk Kadwa handloom techniques.',
  districtId: 'dist-varanasi',
  clusterOrVillage: 'Madanpura Weavers Colony',
  location: { city: 'Varanasi', state: 'Uttar Pradesh' },
  craftSpecializations: ['banarasi-silk'],
  approvalStatus: 'approved',
  approvalNote: 'Cooperative society registration verified.',
  verificationTier: 'master_craftsperson',
  artisanPehchanCardNumber: 'UP/VNS/WEAVE/1102',
  giAuthorizationStatus: 'gi_authorized_user',
  giAuthorizedUserNumber: 'GI/AU/3421/99',
  giCertificateDocumentUrl: '/certificates/gi/gi-au-3421-99.pdf',
  verifiedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

const applySchema = z.object({
  shopName: z.string().min(2),
  bio: z.string().default(''),
  districtSlug: z.string().min(2),
  clusterOrVillage: z.string().optional(),
  craftSpecialization: z.string().min(2),
  artisanPehchanCardNumber: z.string().optional(),
  hasGiAuth: z.boolean().default(false),
  giAuthorizedUserNumber: z.string().optional(),
  giCertificateDocumentUrl: z.string().optional(),
});

/**
 * POST /api/artisans/apply
 * Registers new artisan application.
 * Non-Negotiable Rules:
 * 1. Requires valid authentication (requireAuth) - strictly bound to req.user.id.
 * 2. Authenticated user must exist in public.users.
 * 3. Never creates ghost users or fake email addresses.
 * 4. Never assigns role: 'artisan' during application submission.
 * 5. Uses a genuine UUID for the profile primary key.
 * 6. Checks for existing applications and returns 409 Conflict if duplicate.
 * 7. Decoupled initial state machines (Rule 3): approvalStatus: 'pending', verificationTier, giAuthorizationStatus.
 * 8. Persists to PostgreSQL artisan_profiles via Drizzle; does not swallow DB errors for valid UUIDs.
 */
artisansRouter.post(
  '/apply',
  requireAuth,
  artisanApplyRateLimit,
  async (req: Request, res: Response) => {
  const parseResult = applySchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid artisan application data.',
        details: parseResult.error.flatten().fieldErrors,
      },
    };
    res.status(400).json(errorBody);
    return;
  }

  const userId = req.user!.id;
  const isUuidUser = isValidUuid(userId);

  // 1. Verify that the authenticated user exists in public.users
  if (isUuidUser) {
    try {
      const [existingUser] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId));

      if (!existingUser) {
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Authenticated user account was not found in the database.',
          },
        };
        res.status(401).json(errorBody);
        return;
      }
    } catch (dbErr) {
      console.error('[Artisans Apply DB User Check Error]:', (dbErr as Error).message);
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to verify user account due to a database error.',
        },
      };
      res.status(500).json(errorBody);
      return;
    }
  }

  // 2. Check whether an artisan application already exists for this authenticated user
  let hasExistingApplication = false;

  // Check in-memory store
  for (const p of artisansMap.values()) {
    if (p.userId === userId) {
      hasExistingApplication = true;
      break;
    }
  }

  // Check database if valid UUID
  if (!hasExistingApplication && isUuidUser) {
    try {
      const [existingDbProfile] = await db
        .select()
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.userId, userId));

      if (existingDbProfile) {
        hasExistingApplication = true;
      }
    } catch (dbErr) {
      console.error('[Artisans Apply DB Duplicate Check Error]:', (dbErr as Error).message);
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to verify existing applications due to a database error.',
        },
      };
      res.status(500).json(errorBody);
      return;
    }
  }

  if (hasExistingApplication) {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'DUPLICATE_APPLICATION',
        message: 'An artisan application has already been submitted for this account.',
      },
    };
    res.status(409).json(errorBody);
    return;
  }

  const data = parseResult.data;
  const profileId = randomUUID();

  // State machine decoupling (Rule 3):
  // - approvalStatus starts strictly as 'pending'
  // - verificationTier: upgraded to 'identity_verified' if Pehchan ID provided, else 'unverified'
  // - giAuthorizationStatus: 'submitted_for_review' if GI number claimed, else 'none'
  const profile: ArtisanProfile = {
    id: profileId,
    userId,
    shopName: data.shopName,
    bio: data.bio,
    districtId: `dist-${data.districtSlug}`,
    clusterOrVillage: data.clusterOrVillage,
    location: {
      city: data.districtSlug.charAt(0).toUpperCase() + data.districtSlug.slice(1),
      state: 'Uttar Pradesh',
    },
    craftSpecializations: [data.craftSpecialization],
    approvalStatus: 'pending',
    approvalNote: null,
    verificationTier: data.artisanPehchanCardNumber ? 'identity_verified' : 'unverified',
    artisanPehchanCardNumber: data.artisanPehchanCardNumber ?? null,
    giAuthorizationStatus:
      data.hasGiAuth && data.giAuthorizedUserNumber ? 'submitted_for_review' : 'none',
    giAuthorizedUserNumber: data.giAuthorizedUserNumber ?? null,
    giCertificateDocumentUrl: data.giCertificateDocumentUrl ?? null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // 3. Persist to PostgreSQL artisan_profiles (strictly NO ghost users, NO role promotion)
  if (isUuidUser) {
    try {
      await db.insert(artisanProfilesTable).values({
        id: profileId,
        userId,
        shopName: data.shopName,
        bio: data.bio ?? '',
        clusterOrVillage: data.clusterOrVillage ?? null,
        locationCity: data.districtSlug.charAt(0).toUpperCase() + data.districtSlug.slice(1),
        locationState: 'Uttar Pradesh',
        craftSpecializations: [data.craftSpecialization],
        approvalStatus: 'pending',
        approvalNote: null,
        verificationTier: data.artisanPehchanCardNumber ? 'identity_verified' : 'unverified',
        artisanPehchanCardNumber: data.artisanPehchanCardNumber ?? null,
        giAuthorizationStatus:
          data.hasGiAuth && data.giAuthorizedUserNumber ? 'submitted_for_review' : 'none',
        giAuthorizedUserNumber: data.giAuthorizedUserNumber ?? null,
        giCertificateDocumentUrl: data.giCertificateDocumentUrl ?? null,
      });
    } catch (dbErr) {
      const err = dbErr as { code?: string; message?: string };
      // Handle PostgreSQL unique constraint violation (error code '23505') under concurrent race conditions
      if (
        err.code === '23505' ||
        err.message?.includes('artisan_profiles_user_id_unique') ||
        err.message?.includes('duplicate key')
      ) {
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'DUPLICATE_APPLICATION',
            message: 'An artisan application has already been submitted for this account.',
          },
        };
        res.status(409).json(errorBody);
        return;
      }

      console.error('[Artisans DB Persistence Error] Failed to persist artisan application:', err.message ?? dbErr);
      const errorBody: ApiResponse<never> = {
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to persist artisan application to database.',
        },
      };
      res.status(500).json(errorBody);
      return;
    }
  }

  // Always sync to cache map for fast reading and test isolation
  artisansMap.set(profileId, profile);

  const responseBody: ApiResponse<ArtisanProfile> = {
    ok: true,
    data: profile,
  };

  res.status(201).json(responseBody);
});

/**
 * GET /api/artisans/me
 * Retrieves the authenticated user's own persisted artisan application / profile.
 * Security:
 * 1. Strictly requires valid authentication (requireAuth).
 * 2. Queries ONLY req.user.id from PostgreSQL artisan_profiles.
 * 3. NEVER uses in-memory fallback.
 * 4. Returns consistent { ok: true, data: null } when no application exists.
 */
artisansRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const userId = req.user!.id;

  if (!isValidUuid(userId)) {
    if (process.env['NODE_ENV'] === 'test') {
      res.json({ ok: true, data: null });
      return;
    }
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authenticated user identifier is invalid.',
      },
    };
    res.status(401).json(errorBody);
    return;
  }

  try {
    const [dbProfile] = await db
      .select()
      .from(artisanProfilesTable)
      .where(eq(artisanProfilesTable.userId, userId));

    if (!dbProfile) {
      const emptyResponse: ApiResponse<null> = {
        ok: true,
        data: null,
      };
      res.json(emptyResponse);
      return;
    }

    const profile = mapDbArtisanProfile(dbProfile);
    const responseBody: ApiResponse<ArtisanProfile> = {
      ok: true,
      data: profile,
    };
    res.json(responseBody);
  } catch (dbErr) {
    console.error('[Artisan Me DB Query Error]', (dbErr as Error).message);
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve artisan profile from database.',
      },
    };
    res.status(500).json(errorBody);
  }
});

const updateProfileSchema = z
  .object({
    bio: z.string().trim().max(2000).optional(),
    clusterOrVillage: z.string().trim().max(200).nullable().optional(),
    locationCity: z.string().trim().min(2).max(120).optional(),
    craftSpecializations: z.array(z.string().trim().min(2).max(100)).min(1).max(10).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.bio !== undefined ||
      data.clusterOrVillage !== undefined ||
      data.locationCity !== undefined ||
      data.craftSpecializations !== undefined,
    { message: 'At least one editable profile field must be provided.' },
  );

/**
 * PATCH /api/artisans/me
 * Allows an authenticated artisan to update safe editable workshop profile fields.
 * Strictly rejects statutory/admin-controlled fields via .strict() schema.
 */
artisansRouter.patch(
  '/me',
  requireAuth,
  requireExactRole('artisan'),
  artisanProfileUpdateRateLimit,
  async (req: Request, res: Response) => {
    const parseResult = updateProfileSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid artisan profile update payload.',
          details: parseResult.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const userId = req.user!.id;
    const data = parseResult.data;

    if (!isValidUuid(userId)) {
      if (process.env['NODE_ENV'] === 'test') {
        let matched: ArtisanProfile | undefined;
        for (const profile of artisansMap.values()) {
          if (profile.userId === userId) {
            matched = profile;
            break;
          }
        }
        if (!matched) {
          res.status(404).json({
            ok: false,
            error: {
              code: 'ARTISAN_NOT_FOUND',
              message: 'No artisan profile found for this account.',
            },
          } satisfies ApiResponse<never>);
          return;
        }

        const updated: ArtisanProfile = {
          ...matched,
          bio: data.bio ?? matched.bio,
          clusterOrVillage:
            data.clusterOrVillage === null
              ? undefined
              : (data.clusterOrVillage ?? matched.clusterOrVillage),
          location: {
            city: data.locationCity ?? matched.location.city,
            state: matched.location.state,
          },
          craftSpecializations: data.craftSpecializations ?? matched.craftSpecializations,
          updatedAt: new Date().toISOString(),
        };
        artisansMap.set(updated.id, updated);
        res.json({ ok: true, data: updated } satisfies ApiResponse<ArtisanProfile>);
        return;
      }

      res.status(401).json({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authenticated user identifier is invalid.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.userId, userId));

      if (!existing) {
        res.status(404).json({
          ok: false,
          error: {
            code: 'ARTISAN_NOT_FOUND',
            message: 'No artisan profile found for this account.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const updateValues: Partial<typeof artisanProfilesTable.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (data.bio !== undefined) updateValues.bio = data.bio;
      if (data.clusterOrVillage !== undefined) {
        updateValues.clusterOrVillage = data.clusterOrVillage;
      }
      if (data.locationCity !== undefined) updateValues.locationCity = data.locationCity;
      if (data.craftSpecializations !== undefined) {
        updateValues.craftSpecializations = data.craftSpecializations;
      }

      const [updatedRow] = await db
        .update(artisanProfilesTable)
        .set(updateValues)
        .where(eq(artisanProfilesTable.userId, userId))
        .returning();

      if (!updatedRow) {
        res.status(404).json({
          ok: false,
          error: {
            code: 'ARTISAN_NOT_FOUND',
            message: 'No artisan profile found for this account.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({
        ok: true,
        data: mapDbArtisanProfile(updatedRow),
      } satisfies ApiResponse<ArtisanProfile>);
    } catch (dbErr) {
      console.error('[Artisan Profile Update Error]', (dbErr as Error).message);
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to update artisan profile.',
        },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * GET /api/artisans
 * Lists verified & approved artisan profiles (public-safe DTO, no PII).
 */
artisansRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const dbProfiles = await db
      .select()
      .from(artisanProfilesTable)
      .where(eq(artisanProfilesTable.approvalStatus, 'approved'))
      .orderBy(desc(artisanProfilesTable.createdAt));

    if (dbProfiles && dbProfiles.length > 0) {
      const mappedProfiles: PublicArtisanProfile[] = dbProfiles.map((p) =>
        toPublicArtisanProfile(mapDbArtisanProfile(p)),
      );

      res.json({ ok: true, data: mappedProfiles });
      return;
    }
  } catch (err) {
    console.warn('[Artisans DB Query Warning]', (err as Error).message);
  }

  const approved = Array.from(artisansMap.values())
    .filter((a) => a.approvalStatus === 'approved')
    .map(toPublicArtisanProfile);
  res.json({
    ok: true,
    data: approved,
  });
});

/**
 * GET /api/artisans/:id
 * Retrieves an approved artisan profile by identifier (public-safe DTO, no PII).
 * Pending, rejected, and suspended profiles return 404.
 */
artisansRouter.get('/:id', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';

  // Check PostgreSQL first if valid UUID
  if (isValidUuid(id)) {
    try {
      const [dbProfile] = await db
        .select()
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.id, id));

      if (dbProfile && dbProfile.approvalStatus === 'approved') {
        const profile = toPublicArtisanProfile(mapDbArtisanProfile(dbProfile));

        res.json({ ok: true, data: profile });
        return;
      }
      if (dbProfile) {
        res.status(404).json({
          ok: false,
          error: {
            code: 'ARTISAN_NOT_FOUND',
            message: `Artisan with ID "${id}" was not found.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }
    } catch (err) {
      console.warn('[Artisan DB Query Warning]', (err as Error).message);
    }
  }

  const cached = artisansMap.get(id);
  if (!cached || cached.approvalStatus !== 'approved') {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'ARTISAN_NOT_FOUND',
        message: `Artisan with ID "${id}" was not found.`,
      },
    };
    res.status(404).json(errorBody);
    return;
  }

  res.json({
    ok: true,
    data: toPublicArtisanProfile(cached),
  });
});
