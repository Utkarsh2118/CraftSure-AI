import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { artisansMap } from './artisans.router';
import { db, usersTable, artisanProfilesTable } from '../../database';
import { DEMO_TOKENS } from '../../middleware/authenticate';

describe('Artisans API routes with PostgreSQL Persistence', () => {
  const app = createApp();

  beforeEach(() => {
    // Clear out non-seed test entries
    for (const key of Array.from(artisansMap.keys())) {
      if (key !== 'artisan-lucknow-01' && key !== 'artisan-varanasi-01') {
        artisansMap.delete(key);
      }
    }
  });

  it('rejects unauthenticated requests to POST /api/artisans/apply with 401', async () => {
    const res = await request(app)
      .post('/api/artisans/apply')
      .send({
        shopName: 'Unauthenticated Studio',
        districtSlug: 'lucknow',
        craftSpecialization: 'lucknow-chikankari',
      });

    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('registers a new artisan with decoupled initial state machines for authenticated user', async () => {
    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        shopName: 'Madanpura Pure Weaves',
        bio: 'Generational weavers of Varanasi Kadwa silk',
        districtSlug: 'varanasi',
        craftSpecialization: 'banarasi-silk',
        artisanPehchanCardNumber: 'UP/VNS/9921',
        hasGiAuth: true,
        giAuthorizedUserNumber: 'GI/AU/9921/99',
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    // Verified bound to authenticated user
    expect(res.body.data.userId).toBe('user-buyer-01');
    // Non-negotiable Rule 3: decoupled states
    expect(res.body.data.approvalStatus).toBe('pending');
    expect(res.body.data.verificationTier).toBe('identity_verified'); // Pehchan card ID provided
    expect(res.body.data.giAuthorizationStatus).toBe('submitted_for_review'); // Not yet authorized until audited

    // Verify retrieval by ID
    const getRes = await request(app).get(`/api/artisans/${res.body.data.id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.shopName).toBe('Madanpura Pure Weaves');
    expect(getRes.body.data.craftSpecializations).toContain('banarasi-silk');
  });

  it('rejects duplicate application from the same authenticated user with 409 Conflict', async () => {
    // 1. First submission
    const firstRes = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        shopName: 'First Application Shop',
        districtSlug: 'lucknow',
        craftSpecialization: 'lucknow-chikankari',
      });

    expect(firstRes.status).toBe(201);
    expect(firstRes.body.ok).toBe(true);

    // 2. Second submission by same user
    const secondRes = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        shopName: 'Duplicate Application Attempt',
        districtSlug: 'lucknow',
        craftSpecialization: 'zari-zardozi',
      });

    expect(secondRes.status).toBe(409);
    expect(secondRes.body.ok).toBe(false);
    expect(secondRes.body.error.code).toBe('DUPLICATE_APPLICATION');
    expect(secondRes.body.error.message).toContain('already been submitted');
  });

  it('registers an unverified artisan when no Pehchan ID is provided', async () => {
    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        shopName: 'Sambhal Horn & Bone Studio',
        districtSlug: 'sambhal',
        craftSpecialization: 'sambhal-horn-craft',
        hasGiAuth: false,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.userId).toBe('user-artisan-01');
    expect(res.body.data.verificationTier).toBe('unverified');
    expect(res.body.data.giAuthorizationStatus).toBe('none');
    expect(res.body.data.approvalStatus).toBe('pending');
  });

  it('rejects invalid artisan application with validation details (400)', async () => {
    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        shopName: '', // Min length 2 validation
        districtSlug: 'varanasi',
        craftSpecialization: '',
      });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toHaveProperty('shopName');
  });

  it('returns approved artisans from GET /api/artisans', async () => {
    const res = await request(app).get('/api/artisans');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
    // Every artisan listed in the public directory must be approved
    expect(res.body.data.every((a: { approvalStatus: string }) => a.approvalStatus === 'approved')).toBe(
      true,
    );
  });

  it('returns 404 for unknown artisan identifier', async () => {
    const res = await request(app).get('/api/artisans/unknown-id-xyz');

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('ARTISAN_NOT_FOUND');
  });

  it('strictly NEVER creates ghost users or modifies usersTable during artisan application submission', async () => {
    const validBuyerUuid = '00000000-1111-4222-8333-444444444444';
    // Temporarily register test buyer token mapping
    DEMO_TOKENS['demo-test-uuid-buyer'] = {
      id: validBuyerUuid,
      email: 'verified.buyer@craftsure.ai',
      role: 'buyer',
      displayName: 'Verified Buyer',
    };

    // Mock db.select: user exists in usersTable, but no existing application in artisanProfilesTable
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation((table) => ({
        where: vi.fn().mockImplementation(() => {
          if (table === usersTable) {
            return Promise.resolve([{ id: validBuyerUuid, role: 'buyer', email: 'verified.buyer@craftsure.ai' }]);
          }
          if (table === artisanProfilesTable) {
            return Promise.resolve([]);
          }
          return Promise.resolve([]);
        }),
      })),
    })) as unknown as typeof db.select);

    const insertSpy = vi.spyOn(db, 'insert').mockImplementation(((_table: unknown) => ({
      values: vi.fn().mockResolvedValue(undefined),
    })) as unknown as typeof db.insert);

    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-test-uuid-buyer')
      .send({
        shopName: 'No Ghost User Weaves',
        districtSlug: 'varanasi',
        craftSpecialization: 'banarasi-silk',
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);

    // CRITICAL: Verify insert was called ONLY for artisanProfilesTable, NEVER for usersTable
    const insertedTables = insertSpy.mock.calls.map((call) => call[0]);
    expect(insertedTables).toContain(artisanProfilesTable);
    expect(insertedTables).not.toContain(usersTable);
  });

  it('returns HTTP 500 when database persistence fails rather than returning a misleading 201', async () => {
    const validBuyerUuid = '00000000-2222-4333-8444-555555555555';
    DEMO_TOKENS['demo-db-fail-buyer'] = {
      id: validBuyerUuid,
      email: 'failing.db@craftsure.ai',
      role: 'buyer',
      displayName: 'Failing DB Buyer',
    };

    // User exists, but insert fails
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation((table) => ({
        where: vi.fn().mockImplementation(() => {
          if (table === usersTable) {
            return Promise.resolve([{ id: validBuyerUuid, role: 'buyer' }]);
          }
          return Promise.resolve([]);
        }),
      })),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'insert').mockImplementation((() => ({
      values: vi.fn().mockRejectedValue(new Error('PostgreSQL connection dropped')),
    })) as unknown as typeof db.insert);

    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-db-fail-buyer')
      .send({
        shopName: 'Persistence Failure Studio',
        districtSlug: 'lucknow',
        craftSpecialization: 'lucknow-chikankari',
      });

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_ERROR');
    expect(res.body.error.message).toContain('Failed to persist artisan application');
  });

  it('handles concurrent duplicate application via database unique constraint violation (code 23505) and returns 409', async () => {
    const validBuyerUuid = '00000000-3333-4444-8555-666666666666';
    DEMO_TOKENS['demo-concurrent-buyer'] = {
      id: validBuyerUuid,
      email: 'concurrent.buyer@craftsure.ai',
      role: 'buyer',
      displayName: 'Concurrent Buyer',
    };

    // Pre-check finds user, but pre-check on artisan profiles sees nothing due to concurrency window
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation((table) => ({
        where: vi.fn().mockImplementation(() => {
          if (table === usersTable) {
            return Promise.resolve([{ id: validBuyerUuid, role: 'buyer' }]);
          }
          return Promise.resolve([]);
        }),
      })),
    })) as unknown as typeof db.select);

    // Database throws 23505 unique constraint violation on artisan_profiles.user_id
    const uniqueConstraintError = new Error('duplicate key value violates unique constraint "artisan_profiles_user_id_unique"');
    (uniqueConstraintError as unknown as { code: string }).code = '23505';

    vi.spyOn(db, 'insert').mockImplementation((() => ({
      values: vi.fn().mockRejectedValue(uniqueConstraintError),
    })) as unknown as typeof db.insert);

    const res = await request(app)
      .post('/api/artisans/apply')
      .set('Authorization', 'Bearer demo-concurrent-buyer')
      .send({
        shopName: 'Concurrent Race Studio',
        districtSlug: 'lucknow',
        craftSpecialization: 'lucknow-chikankari',
      });

    expect(res.status).toBe(409);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DUPLICATE_APPLICATION');
    expect(res.body.error.message).toContain('already been submitted');
  });

  describe('GET /api/artisans/me', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/artisans/me');

      expect(res.status).toBe(401);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns the authenticated user persisted artisan profile strictly from PostgreSQL', async () => {
      const validUserUuid = '00000000-4444-4555-8666-777777777777';
      const profileUuid = '11111111-4444-4555-8666-777777777777';
      DEMO_TOKENS['demo-me-artisan'] = {
        id: validUserUuid,
        email: 'approved.artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Approved Weaver',
      };

      const now = new Date();
      vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
        from: vi.fn().mockImplementation((table) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === artisanProfilesTable) {
              return Promise.resolve([
                {
                  id: profileUuid,
                  userId: validUserUuid,
                  shopName: 'Kashi Heritage Loom',
                  bio: 'Master weaver studio',
                  districtId: 'dist-varanasi',
                  clusterOrVillage: 'Madanpura',
                  locationCity: 'Varanasi',
                  locationState: 'Uttar Pradesh',
                  craftSpecializations: ['banarasi-silk'],
                  approvalStatus: 'approved',
                  approvalNote: 'Verified workshop.',
                  verificationTier: 'master_craftsperson',
                  artisanPehchanCardNumber: 'UP/VNS/5511',
                  giAuthorizationStatus: 'gi_authorized_user',
                  giAuthorizedUserNumber: 'GI/AU/5511/01',
                  giCertificateDocumentUrl: null,
                  verifiedAt: now,
                  createdAt: now,
                  updatedAt: now,
                },
              ]);
            }
            return Promise.resolve([]);
          }),
        })),
      })) as unknown as typeof db.select);

      const res = await request(app)
        .get('/api/artisans/me')
        .set('Authorization', 'Bearer demo-me-artisan');

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data).not.toBeNull();
      expect(res.body.data.id).toBe(profileUuid);
      expect(res.body.data.userId).toBe(validUserUuid);
      expect(res.body.data.approvalStatus).toBe('approved');
      expect(res.body.data.shopName).toBe('Kashi Heritage Loom');
    });

    it('returns { ok: true, data: null } when user has no persisted application without falling back to in-memory map', async () => {
      const validUserUuid = '00000000-5555-4666-8777-888888888888';
      DEMO_TOKENS['demo-me-no-app'] = {
        id: validUserUuid,
        email: 'noapp@craftsure.ai',
        role: 'buyer',
        displayName: 'Plain Buyer',
      };

      // Seed an in-memory profile for the same userId to prove GET /me NEVER uses artisansMap
      artisansMap.set('in-memory-should-ignore', {
        id: 'in-memory-should-ignore',
        userId: validUserUuid,
        shopName: 'Phantom In-Memory Shop',
        bio: '',
        districtId: 'dist-lucknow',
        location: { city: 'Lucknow', state: 'Uttar Pradesh' },
        craftSpecializations: ['lucknow-chikankari'],
        approvalStatus: 'approved',
        approvalNote: null,
        verificationTier: 'unverified',
        artisanPehchanCardNumber: null,
        giAuthorizationStatus: 'none',
        giAuthorizedUserNumber: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
        from: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockResolvedValue([]),
        })),
      })) as unknown as typeof db.select);

      const res = await request(app)
        .get('/api/artisans/me')
        .set('Authorization', 'Bearer demo-me-no-app');

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data).toBeNull();
    });

    it('returns HTTP 500 when PostgreSQL query fails on GET /api/artisans/me', async () => {
      const validUserUuid = '00000000-6666-4777-8888-999999999999';
      DEMO_TOKENS['demo-me-db-err'] = {
        id: validUserUuid,
        email: 'dberr@craftsure.ai',
        role: 'buyer',
        displayName: 'DB Error User',
      };

      vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
        from: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockRejectedValue(new Error('Database timeout')),
        })),
      })) as unknown as typeof db.select);

      const res = await request(app)
        .get('/api/artisans/me')
        .set('Authorization', 'Bearer demo-me-db-err');

      expect(res.status).toBe(500);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('DATABASE_ERROR');
    });
  });
});
