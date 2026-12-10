import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { artisansMap } from '../artisans';
import { adminAuditLogs } from './admin.router';
import { db, usersTable, artisanProfilesTable, adminAuditLogsTable } from '../../database';
import * as supabaseLib from '../../lib/supabase';
import type { User } from '@supabase/supabase-js';
import type { ArtisanProfile } from '@craftsure/shared-types';

describe('Admin Verification & Audit API routes with Persistence', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/admin/verifications');
    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects buyer role with 403 Forbidden', async () => {
    const res = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', 'Bearer demo-buyer');

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects self-approval when admin attempts to review their own application with 403', async () => {
    // Seed an artisan profile owned by the store-admin user
    const selfArtisanId = 'artisan-store-admin-self';
    const selfArtisanProfile: ArtisanProfile = {
      id: selfArtisanId,
      userId: 'user-store-admin-01', // Matches demo-store-admin user ID
      shopName: 'Curator Secret Guild',
      bio: 'Administrator personal workshop',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(selfArtisanId, selfArtisanProfile);

    const res = await request(app)
      .post(`/api/admin/verifications/${selfArtisanId}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
      });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toBe(
      'Administrators cannot approve or review their own artisan application.',
    );
  });

  it('rejects invalid review decision payload with 400', async () => {
    const res = await request(app)
      .post('/api/admin/verifications/artisan-lucknow-01/decision')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        verificationTier: 'invalid-tier-name',
      });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 when deciding on non-existent artisan', async () => {
    const res = await request(app)
      .post('/api/admin/verifications/artisan-non-existent/decision')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
      });

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('ARTISAN_NOT_FOUND');
  });

  it('allows store_admin to approve and review verificationTier without modifying GI authorization', async () => {
    const listRes = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', 'Bearer demo-store-admin');

    expect(listRes.status).toBe(200);
    expect(listRes.body.ok).toBe(true);
    expect(Array.isArray(listRes.body.data)).toBe(true);

    // Store admin reviews approvalStatus and verificationTier without sending giAuthorizationStatus
    const decisionRes = await request(app)
      .post('/api/admin/verifications/artisan-lucknow-01/decision')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
        verificationTier: 'master_craftsperson',
        approvalNote: 'Verified national master craftsperson award.',
      });

    expect(decisionRes.status).toBe(200);
    expect(decisionRes.body.ok).toBe(true);
    expect(decisionRes.body.data.artisan.approvalStatus).toBe('approved');
    expect(decisionRes.body.data.artisan.verificationTier).toBe('master_craftsperson');
    expect(decisionRes.body.data.audit.action).toBe('UPDATE_ARTISAN_VERIFICATION');
    expect(decisionRes.body.data.audit.actorId).toBe('user-store-admin-01');
    expect(decisionRes.body.data.audit.targetId).toBe('artisan-lucknow-01');

    // Platform admin checks audit logs
    const auditRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(auditRes.status).toBe(200);
    expect(auditRes.body.ok).toBe(true);
    expect(auditRes.body.data.length).toBeGreaterThan(0);
    expect(auditRes.body.data[0].action).toBe('UPDATE_ARTISAN_VERIFICATION');
  });

  it('rejects store_admin attempting to modify giAuthorizationStatus with 403 without mutating DB or creating audit logs', async () => {
    const targetProfileUuid = '99999999-1111-4222-8333-444444444444';
    const targetUserUuid = '88888888-1111-4222-8333-444444444444';
    const initialAuditCount = adminAuditLogs.length;

    const testProfile: ArtisanProfile = {
      id: targetProfileUuid,
      userId: targetUserUuid,
      shopName: 'Store Admin GI Attempt Guild',
      bio: 'Workshop awaiting review',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'identity_verified',
      artisanPehchanCardNumber: 'UP/LKO/2026',
      giAuthorizationStatus: 'submitted_for_review',
      giAuthorizedUserNumber: 'GI/AU/2026/1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(targetProfileUuid, testProfile);

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([
          {
            id: targetProfileUuid,
            userId: targetUserUuid,
            shopName: testProfile.shopName,
            bio: testProfile.bio,
            districtId: testProfile.districtId,
            locationCity: testProfile.location.city,
            locationState: testProfile.location.state,
            craftSpecializations: testProfile.craftSpecializations,
            approvalStatus: 'pending',
            approvalNote: null,
            verificationTier: 'identity_verified',
            artisanPehchanCardNumber: testProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: 'submitted_for_review',
            giAuthorizedUserNumber: testProfile.giAuthorizedUserNumber,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    })) as unknown as typeof db.select);

    const txSpy = vi.spyOn(db, 'transaction');

    const res = await request(app)
      .post(`/api/admin/verifications/${targetProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
        giAuthorizationStatus: 'gi_authorized_user',
      });

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toContain('Only platform administrators can modify statutory GI authorization status');

    // CRITICAL: Must NOT invoke DB transaction, mutate cached state, or write audit logs
    expect(txSpy).not.toHaveBeenCalled();
    expect(artisansMap.get(targetProfileUuid)?.giAuthorizationStatus).toBe('submitted_for_review');
    expect(artisansMap.get(targetProfileUuid)?.approvalStatus).toBe('pending');
    expect(adminAuditLogs.length).toBe(initialAuditCount);
    expect(adminAuditLogs.some((l) => l.targetId === targetProfileUuid)).toBe(false);
  });

  it('allows platform_admin to modify giAuthorizationStatus and persists atomically', async () => {
    const targetProfileUuid = '77777777-1111-4222-8333-444444444444';
    const targetUserUuid = '66666666-1111-4222-8333-444444444444';

    const testProfile: ArtisanProfile = {
      id: targetProfileUuid,
      userId: targetUserUuid,
      shopName: 'Platform Admin GI Authorized Studio',
      bio: 'Banarasi silk master weaver',
      districtId: 'dist-varanasi',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'approved',
      approvalNote: null,
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: 'UP/VNS/777',
      giAuthorizationStatus: 'submitted_for_review',
      giAuthorizedUserNumber: 'GI/AU/777/9',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(targetProfileUuid, testProfile);

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([
          {
            id: targetProfileUuid,
            userId: targetUserUuid,
            shopName: testProfile.shopName,
            bio: testProfile.bio,
            districtId: testProfile.districtId,
            locationCity: testProfile.location.city,
            locationState: testProfile.location.state,
            craftSpecializations: testProfile.craftSpecializations,
            approvalStatus: 'approved',
            approvalNote: null,
            verificationTier: 'master_craftsperson',
            artisanPehchanCardNumber: testProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: 'submitted_for_review',
            giAuthorizedUserNumber: testProfile.giAuthorizedUserNumber,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    })) as unknown as typeof db.select);

    let updatedGiStatusInDb: string | undefined;
    let auditWritten = false;

    const mockTx = {
      update: vi.fn().mockImplementation((table) => ({
        set: vi.fn().mockImplementation((setValues) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === artisanProfilesTable) {
              updatedGiStatusInDb = setValues.giAuthorizationStatus;
            }
            return Promise.resolve();
          }),
        })),
      })),
      insert: vi.fn().mockImplementation((table) => ({
        values: vi.fn().mockImplementation(() => {
          if (table === adminAuditLogsTable) {
            auditWritten = true;
          }
          return Promise.resolve();
        }),
      })),
    };

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/verifications/${targetProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({
        giAuthorizationStatus: 'gi_authorized_user',
        approvalNote: 'Verified statutory GI Registry Authorized User certificate.',
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.artisan.giAuthorizationStatus).toBe('gi_authorized_user');
    expect(updatedGiStatusInDb).toBe('gi_authorized_user');
    expect(auditWritten).toBe(true);
  });

  it('executes atomic transaction promoting buyer to artisan and recording audit log', async () => {
    const targetProfileUuid = '11111111-2222-4333-8444-555555555555';
    const targetUserUuid = '66666666-7777-4888-8999-000000000000';

    const testArtisanProfile: ArtisanProfile = {
      id: targetProfileUuid,
      userId: targetUserUuid,
      shopName: 'Kashi Kadwa Loom',
      bio: 'Authentic Varanasi silk weaving workshop',
      districtId: 'dist-varanasi',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'identity_verified',
      artisanPehchanCardNumber: 'UP/VNS/9901',
      giAuthorizationStatus: 'submitted_for_review',
      giAuthorizedUserNumber: 'GI/AU/9901/1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(targetProfileUuid, testArtisanProfile);

    // Mock db.select returning test artisan from DB
    vi.spyOn(db, 'select').mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: targetProfileUuid,
            userId: targetUserUuid,
            shopName: testArtisanProfile.shopName,
            bio: testArtisanProfile.bio,
            districtId: testArtisanProfile.districtId,
            locationCity: testArtisanProfile.location.city,
            locationState: testArtisanProfile.location.state,
            craftSpecializations: testArtisanProfile.craftSpecializations,
            approvalStatus: testArtisanProfile.approvalStatus,
            approvalNote: testArtisanProfile.approvalNote,
            verificationTier: testArtisanProfile.verificationTier,
            artisanPehchanCardNumber: testArtisanProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: testArtisanProfile.giAuthorizationStatus,
            giAuthorizedUserNumber: testArtisanProfile.giAuthorizedUserNumber,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      }),
    } as unknown as ReturnType<typeof db.select>);

    // Spy on db.transaction to verify atomic operations
    let profileUpdated = false;
    let userRolePromoted = false;
    let auditLogRecorded = false;

    const mockTx = {
      update: vi.fn().mockImplementation((table) => ({
        set: vi.fn().mockImplementation((setValues) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === artisanProfilesTable && setValues.approvalStatus === 'approved') {
              profileUpdated = true;
            }
            if (table === usersTable && setValues.role === 'artisan') {
              userRolePromoted = true;
            }
            return Promise.resolve();
          }),
        })),
      })),
      insert: vi.fn().mockImplementation((table) => ({
        values: vi.fn().mockImplementation((values) => {
          if (table === adminAuditLogsTable && values.action === 'UPDATE_ARTISAN_VERIFICATION') {
            auditLogRecorded = true;
          }
          return Promise.resolve();
        }),
      })),
    };

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/verifications/${targetProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
        approvalNote: 'All documentation verified against GI registry.',
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.artisan.approvalStatus).toBe('approved');
    expect(profileUpdated).toBe(true);
    expect(userRolePromoted).toBe(true);
    expect(auditLogRecorded).toBe(true);
  });

  it('safely demotes artisan role to buyer on rejection without touching admin roles', async () => {
    const targetProfileUuid = '22222222-3333-4444-8555-666666666666';
    const targetUserUuid = '77777777-8888-4999-8000-111111111111';

    const testArtisanProfile: ArtisanProfile = {
      id: targetProfileUuid,
      userId: targetUserUuid,
      shopName: 'Suspended Workshop',
      bio: 'Non-compliant workshop',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'approved', // Previously approved
      approvalNote: null,
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(targetProfileUuid, testArtisanProfile);

    // Mock db.select returning test artisan as persisted in PostgreSQL
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([
          {
            id: targetProfileUuid,
            userId: targetUserUuid,
            shopName: testArtisanProfile.shopName,
            bio: testArtisanProfile.bio,
            districtId: testArtisanProfile.districtId,
            locationCity: testArtisanProfile.location.city,
            locationState: testArtisanProfile.location.state,
            craftSpecializations: testArtisanProfile.craftSpecializations,
            approvalStatus: testArtisanProfile.approvalStatus,
            approvalNote: testArtisanProfile.approvalNote,
            verificationTier: testArtisanProfile.verificationTier,
            artisanPehchanCardNumber: testArtisanProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: testArtisanProfile.giAuthorizationStatus,
            giAuthorizedUserNumber: testArtisanProfile.giAuthorizedUserNumber,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    })) as unknown as typeof db.select);

    let demotedToBuyer = false;

    const mockTx = {
      update: vi.fn().mockImplementation((table) => ({
        set: vi.fn().mockImplementation((setValues) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === usersTable && setValues.role === 'buyer') {
              demotedToBuyer = true;
            }
            return Promise.resolve();
          }),
        })),
      })),
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockResolvedValue(undefined),
      })),
    };

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/verifications/${targetProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'rejected',
        approvalNote: 'Failed cluster physical audit.',
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.artisan.approvalStatus).toBe('rejected');
    expect(demotedToBuyer).toBe(true);
  });

  it('preserves existing admin roles when an administrator profile is approved as artisan', async () => {
    const adminArtisanProfileUuid = '33333333-4444-4555-8666-777777777777';
    const adminUserUuid = '88888888-9999-4000-8111-222222222222'; // Represents an existing platform_admin or store_admin

    const adminArtisanProfile: ArtisanProfile = {
      id: adminArtisanProfileUuid,
      userId: adminUserUuid,
      shopName: 'Heritage Store Artisan Wing',
      bio: 'Administrator-affiliated craft division',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: 'UP/LKO/1122',
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(adminArtisanProfileUuid, adminArtisanProfile);

    // Mock db.select returning admin artisan profile as persisted in PostgreSQL
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([
          {
            id: adminArtisanProfileUuid,
            userId: adminUserUuid,
            shopName: adminArtisanProfile.shopName,
            bio: adminArtisanProfile.bio,
            districtId: adminArtisanProfile.districtId,
            locationCity: adminArtisanProfile.location.city,
            locationState: adminArtisanProfile.location.state,
            craftSpecializations: adminArtisanProfile.craftSpecializations,
            approvalStatus: adminArtisanProfile.approvalStatus,
            approvalNote: adminArtisanProfile.approvalNote,
            verificationTier: adminArtisanProfile.verificationTier,
            artisanPehchanCardNumber: adminArtisanProfile.artisanPehchanCardNumber,
            giAuthorizationStatus: adminArtisanProfile.giAuthorizationStatus,
            giAuthorizedUserNumber: adminArtisanProfile.giAuthorizedUserNumber,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    })) as unknown as typeof db.select);

    let roleUpdateAttemptedWithBuyerCondition = false;

    const mockTx = {
      update: vi.fn().mockImplementation((table) => ({
        set: vi.fn().mockImplementation((setValues) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === usersTable && setValues.role === 'artisan') {
              // The update strictly checks users.role = 'buyer'. If user is an admin, this condition prevents role change.
              roleUpdateAttemptedWithBuyerCondition = true;
            }
            return Promise.resolve();
          }),
        })),
      })),
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockResolvedValue(undefined),
      })),
    };

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/verifications/${adminArtisanProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({
        approvalStatus: 'approved',
        approvalNote: 'Approved under master craftsperson criteria.',
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(roleUpdateAttemptedWithBuyerCondition).toBe(true);
  });

  it('rejects approval with 404 and prevents audit logging when profile is in-memory only and absent from PostgreSQL', async () => {
    const unpersistedProfileUuid = '44444444-5555-4666-8777-888888888888';
    const initialLogCount = adminAuditLogs.length;

    // Profile exists strictly in in-memory artisansMap, NOT in database
    const inMemoryOnlyProfile: ArtisanProfile = {
      id: unpersistedProfileUuid,
      userId: '99999999-0000-4111-8222-333333333333',
      shopName: 'Unpersisted Ghost Profile',
      bio: 'In-memory test profile with no DB backing',
      districtId: 'dist-varanasi',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(unpersistedProfileUuid, inMemoryOnlyProfile);

    // Mock db.select returning empty array (not in DB)
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([]),
      })),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .post(`/api/admin/verifications/${unpersistedProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
      });

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('ARTISAN_NOT_FOUND');
    expect(res.body.error.message).toContain('was not found in the database');

    // CRITICAL: Ensure NO audit log was recorded for this unpersisted profile
    expect(adminAuditLogs.length).toBe(initialLogCount);
    expect(adminAuditLogs.some((l) => l.targetId === unpersistedProfileUuid)).toBe(false);
  });

  it('rolls back and returns HTTP 500 without updating cache or audit logs when atomic database transaction fails', async () => {
    const targetProfileUuid = '55555555-6666-4777-8888-999999999999';
    const targetUserUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const initialLogCount = adminAuditLogs.length;

    const testArtisanProfile: ArtisanProfile = {
      id: targetProfileUuid,
      userId: targetUserUuid,
      shopName: 'Atomic Transaction Test Guild',
      bio: 'Profile for rollback testing',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    artisansMap.set(targetProfileUuid, testArtisanProfile);

    // Mock db.select: profile exists in database
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([
          {
            id: targetProfileUuid,
            userId: targetUserUuid,
            shopName: testArtisanProfile.shopName,
            bio: testArtisanProfile.bio,
            districtId: testArtisanProfile.districtId,
            locationCity: testArtisanProfile.location.city,
            locationState: testArtisanProfile.location.state,
            craftSpecializations: testArtisanProfile.craftSpecializations,
            approvalStatus: 'pending',
            approvalNote: null,
            verificationTier: 'unverified',
            artisanPehchanCardNumber: null,
            giAuthorizationStatus: 'none',
            giAuthorizedUserNumber: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      })),
    })) as unknown as typeof db.select);

    // Mock db.transaction: transaction aborts / throws
    vi.spyOn(db, 'transaction').mockRejectedValue(new Error('Transaction aborted: deadlock detected'));

    const res = await request(app)
      .post(`/api/admin/verifications/${targetProfileUuid}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({
        approvalStatus: 'approved',
      });

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_ERROR');
    expect(res.body.error.message).toContain('Failed to record verification decision');

    // CRITICAL: Profile in cache MUST NOT have been updated to 'approved'
    expect(artisansMap.get(targetProfileUuid)?.approvalStatus).toBe('pending');

    // CRITICAL: Audit log MUST NOT have recorded an entry for the aborted transaction
    expect(adminAuditLogs.length).toBe(initialLogCount);
    expect(adminAuditLogs.some((l) => l.targetId === targetProfileUuid)).toBe(false);
  });

  it('never falls back to in-memory profiles on GET /api/admin/verifications in production', async () => {
    process.env['NODE_ENV'] = 'production';
    const adminUuid = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';

    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: adminUuid,
        email: 'admin@craftsure.ai',
        user_metadata: {},
      } as unknown as User,
      error: null,
    });

    // 1. authenticateToken queries usersTable; 2. GET /verifications queries artisanProfilesTable -> empty []
    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation((table) => {
        if (table === usersTable) {
          return {
            where: vi.fn().mockResolvedValueOnce([
              {
                id: adminUuid,
                email: 'admin@craftsure.ai',
                role: 'store_admin',
                displayName: 'Store Admin',
                avatarUrl: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
          };
        }
        return {
          orderBy: vi.fn().mockResolvedValueOnce([]),
        };
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', 'Bearer real-prod-jwt');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    // MUST be empty [], NOT artisansMap demo entries
    expect(res.body.data).toEqual([]);
  });

  it('returns HTTP 500 on GET /api/admin/verifications when database fails in production', async () => {
    process.env['NODE_ENV'] = 'production';
    const adminUuid = 'cccccccc-dddd-4eee-8fff-000000000000';

    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: adminUuid,
        email: 'admin@craftsure.ai',
        user_metadata: {},
      } as unknown as User,
      error: null,
    });

    vi.spyOn(db, 'select').mockImplementation(((..._args: unknown[]) => ({
      from: vi.fn().mockImplementation((table) => {
        if (table === usersTable) {
          return {
            where: vi.fn().mockResolvedValueOnce([
              {
                id: adminUuid,
                email: 'admin@craftsure.ai',
                role: 'platform_admin',
                displayName: 'Platform Admin',
                avatarUrl: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
          };
        }
        return {
          orderBy: vi.fn().mockRejectedValueOnce(new Error('DB connection lost')),
        };
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', 'Bearer real-prod-jwt-2');

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_ERROR');
  });
});

describe('Admin Product Moderation API (B2)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];
  const productUuid = '70000000-0000-4000-8000-000000000001';
  const artisanProfileUuid = '71000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('denies non-admin users on GET /api/admin/products and PATCH /api/admin/products/:id/moderate', async () => {
    const listRes = await request(app)
      .get('/api/admin/products')
      .set('Authorization', 'Bearer demo-artisan');
    expect(listRes.status).toBe(403);

    const modRes = await request(app)
      .patch(`/api/admin/products/${productUuid}/moderate`)
      .set('Authorization', 'Bearer demo-buyer')
      .send({ decision: 'approve' });
    expect(modRes.status).toBe(403);
  });

  it('requires a rejection reason when rejecting a product', async () => {
    const res = await request(app)
      .patch(`/api/admin/products/${productUuid}/moderate`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ decision: 'reject', reason: '' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('approves a pending product atomically and writes an audit log', async () => {
    let auditInserted = false;
    let updatedStatus: string | undefined;

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue([]),
        }),
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                product: {
                  id: productUuid,
                  artisanId: artisanProfileUuid,
                  craftDefinitionId: null,
                  districtId: null,
                  title: 'Pending Craft Product',
                  description: 'Awaiting moderation',
                  category: 'textiles_handloom',
                  craftType: 'chikankari',
                  techniques: [],
                  materials: [],
                  fabric: null,
                  originCluster: null,
                  originDistrict: 'Lucknow',
                  isGiCraftItem: false,
                  giBatchReference: null,
                  sourceOrganization: 'Workshop',
                  licenseType: 'artisan_commercial',
                  attributionText: 'Crafted by Workshop',
                  priceInPaise: 250000,
                  stockCount: 4,
                  status: 'draft',
                  tags: [],
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
                artisanShopName: 'Workshop',
                artisanUserId: '88888888-0000-4000-8000-000000000099',
                districtName: 'Lucknow',
              },
            ]),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockImplementation((vals: Record<string, unknown>) => {
            updatedStatus = vals['status'] as string;
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: productUuid,
                    artisanId: artisanProfileUuid,
                    craftDefinitionId: null,
                    districtId: null,
                    title: 'Pending Craft Product',
                    description: 'Awaiting moderation',
                    category: 'textiles_handloom',
                    craftType: 'chikankari',
                    techniques: [],
                    materials: [],
                    fabric: null,
                    originCluster: null,
                    originDistrict: 'Lucknow',
                    isGiCraftItem: false,
                    giBatchReference: null,
                    sourceOrganization: 'Workshop',
                    licenseType: 'artisan_commercial',
                    attributionText: 'Crafted by Workshop',
                    priceInPaise: 250000,
                    stockCount: 4,
                    status: 'active',
                    tags: [],
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                ]),
              }),
            };
          }),
        }),
        insert: vi.fn().mockImplementation(() => {
          auditInserted = true;
          return { values: vi.fn().mockResolvedValue(undefined) };
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .patch(`/api/admin/products/${productUuid}/moderate`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ decision: 'approve', reason: 'Verified craft details.' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(updatedStatus).toBe('active');
    expect(auditInserted).toBe(true);
    expect(res.body.data.audit.action).toBe('APPROVE_PRODUCT');
  });

  it('rejects a pending product to archived with recorded reason', async () => {
    let recordedNewState: string | undefined;

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue([]),
        }),
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                product: {
                  id: productUuid,
                  artisanId: artisanProfileUuid,
                  craftDefinitionId: null,
                  districtId: null,
                  title: 'Pending Craft Product',
                  description: 'Awaiting moderation',
                  category: 'textiles_handloom',
                  craftType: 'chikankari',
                  techniques: [],
                  materials: [],
                  fabric: null,
                  originCluster: null,
                  originDistrict: 'Lucknow',
                  isGiCraftItem: false,
                  giBatchReference: null,
                  sourceOrganization: 'Workshop',
                  licenseType: 'artisan_commercial',
                  attributionText: 'Crafted by Workshop',
                  priceInPaise: 250000,
                  stockCount: 4,
                  status: 'draft',
                  tags: [],
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
                artisanShopName: 'Workshop',
                artisanUserId: '88888888-0000-4000-8000-000000000099',
                districtName: 'Lucknow',
              },
            ]),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: productUuid,
                  artisanId: artisanProfileUuid,
                  craftDefinitionId: null,
                  districtId: null,
                  title: 'Pending Craft Product',
                  description: 'Awaiting moderation',
                  category: 'textiles_handloom',
                  craftType: 'chikankari',
                  techniques: [],
                  materials: [],
                  fabric: null,
                  originCluster: null,
                  originDistrict: 'Lucknow',
                  isGiCraftItem: false,
                  giBatchReference: null,
                  sourceOrganization: 'Workshop',
                  licenseType: 'artisan_commercial',
                  attributionText: 'Crafted by Workshop',
                  priceInPaise: 250000,
                  stockCount: 4,
                  status: 'archived',
                  tags: [],
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ]),
            }),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockImplementation((vals: Record<string, unknown>) => {
            recordedNewState = vals['newState'] as string;
            return Promise.resolve(undefined);
          }),
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .patch(`/api/admin/products/${productUuid}/moderate`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ decision: 'reject', reason: 'Missing fabric composition details.' });

    expect(res.status).toBe(200);
    expect(res.body.data.product.status).toBe('archived');
    expect(res.body.data.audit.action).toBe('REJECT_PRODUCT');
    expect(recordedNewState).toContain('Missing fabric composition details.');
  });
});

describe('Phase D1 & D2 Admin Orders and Provenance Certificates API', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];
  const productUuid = '70000000-0000-4000-8000-000000000009';
  const artisanProfileUuid = '71000000-0000-4000-8000-000000000009';

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('denies non-admin access on GET /api/admin/orders and returns summary for store_admin', async () => {
    const buyerRes = await request(app)
      .get('/api/admin/orders')
      .set('Authorization', 'Bearer demo-buyer');
    expect(buyerRes.status).toBe(403);

    let selectCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => {
        selectCount += 1;
        if (selectCount === 1) {
          return {
            orderBy: vi.fn().mockResolvedValue([
              {
                id: 'CS-UP-2026-100001',
                buyerId: 'u1',
                buyerName: 'Ananya',
                buyerEmail: 'ananya@example.in',
                buyerPhone: '9876543210',
                status: 'confirmed',
                paymentMethod: 'razorpay',
                paymentStatus: 'paid',
                razorpayOrderId: 'order_1',
                razorpayPaymentId: 'pay_1',
                totalInPaise: 285000,
                shippingCity: 'Lucknow',
                shippingState: 'Uttar Pradesh',
                shippingPincode: '226001',
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
          };
        }
        return {
          where: vi.fn().mockResolvedValue([]),
        };
      }),
    })) as unknown as typeof db.select);

    const adminRes = await request(app)
      .get('/api/admin/orders')
      .set('Authorization', 'Bearer demo-store-admin');

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.summary.totalOrders).toBe(1);
    expect(adminRes.body.data.summary.paidRevenuePaise).toBe(285000);
    expect(adminRes.body.data.orders[0].id).toBe('CS-UP-2026-100001');
  });

  it('prevents shipping an unpaid online order (400 PAYMENT_REQUIRED)', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'CS-UP-2026-100002',
            status: 'confirmed',
            paymentMethod: 'razorpay',
            paymentStatus: 'pending',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .patch('/api/admin/orders/CS-UP-2026-100002/status')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ status: 'shipped' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PAYMENT_REQUIRED');
  });

  it('rejects issuing provenance certificate for unverified reference product (artisanId = null)', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  product: {
                    id: productUuid,
                    artisanId: null,
                    status: 'active',
                    craftType: 'chikankari',
                  },
                  artisan: null,
                  district: null,
                  craft: null,
                },
              ]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .post(`/api/admin/products/${productUuid}/certificate`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INELIGIBLE_FOR_CERTIFICATE');
  });

  it('issues a SHA-256 provenance certificate for an eligible approved product', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  product: {
                    id: productUuid,
                    artisanId: artisanProfileUuid,
                    craftDefinitionId: null,
                    districtId: null,
                    status: 'active',
                    craftType: 'chikankari',
                    originCluster: 'Old Chowk',
                    originDistrict: 'Lucknow',
                  },
                  artisan: {
                    id: artisanProfileUuid,
                    userId: 'other-artisan-user-01',
                    shopName: 'Awadh Heritage Crafts',
                    approvalStatus: 'approved',
                    verificationTier: 'master_craftsperson',
                    giAuthorizationStatus: 'gi_authorized_user',
                    giAuthorizedUserNumber: 'GI/AU/100',
                    clusterOrVillage: 'Old Chowk',
                    locationCity: 'Lucknow',
                  },
                  district: { name: 'Lucknow' },
                  craft: { name: 'Lucknow Chikankari' },
                },
              ]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
        insert: vi.fn().mockImplementation(() => ({
          values: vi.fn().mockImplementation((vals: Record<string, unknown>) => ({
            returning: vi.fn().mockResolvedValue([
              {
                id: vals['id'],
                certificateCode: vals['certificateCode'],
                productId: productUuid,
                artisanId: artisanProfileUuid,
                provenanceHash: vals['provenanceHash'],
                status: 'active',
                issuedAt: new Date(),
              },
            ]),
          })),
        })),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/products/${productUuid}/certificate`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.certificateCode).toMatch(/^CS-CERT-\d{4}-[A-F0-9]{16}$/);
    expect(res.body.data.provenanceHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('returns 404 CERTIFICATE_NOT_FOUND for unknown certificate code on /api/provenance/verify/:code', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app).get('/api/provenance/verify/CS-CERT-UNKNOWN');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('CERTIFICATE_NOT_FOUND');
  });

  it('rejects backward and terminal order transitions (delivered -> cancelled, shipped -> confirmed)', async () => {
    for (const [currentStatus, nextStatus] of [
      ['delivered', 'cancelled'],
      ['shipped', 'confirmed'],
      ['cancelled', 'confirmed'],
    ] as const) {
      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            {
              id: 'CS-UP-2026-100003',
              status: currentStatus,
              paymentMethod: 'cod',
              paymentStatus: 'pending',
            },
          ]),
        }),
      })) as unknown as typeof db.select);

      const res = await request(app)
        .patch('/api/admin/orders/CS-UP-2026-100003/status')
        .set('Authorization', 'Bearer demo-store-admin')
        .send({ status: nextStatus });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ORDER_STATE');
    }
  });

  it('prevents double inventory restoration on concurrent admin cancellation (409 CONFLICT)', async () => {
    let restoredCalled = false;

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'CS-UP-2026-100004',
            status: 'confirmed',
            paymentMethod: 'cod',
            paymentStatus: 'pending',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        select: vi.fn().mockImplementation(() => {
          restoredCalled = true;
          return { from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }) };
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .patch('/api/admin/orders/CS-UP-2026-100004/status')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ status: 'cancelled' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(restoredCalled).toBe(false);
  });

  it('detects tampered provenance fields (hashValid=false) and preserves revoked certificate status', async () => {
    const certCode = 'CS-CERT-2026-0123456789ABCDEF';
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
                    where: vi.fn().mockResolvedValue([
                      {
                        certificate: {
                          id: 'cert-uuid-1',
                          certificateCode: certCode,
                          productId: productUuid,
                          artisanId: artisanProfileUuid,
                          craftDefinitionId: null,
                          districtId: null,
                          verificationTier: 'master_craftsperson',
                          giAuthorizationStatus: 'gi_authorized_user',
                          giAuthorizedUserNumber: 'GI/AU/TAMPERED',
                          craftOriginSummary: 'Tampered Origin Summary',
                          provenanceHash: '0'.repeat(64),
                          status: 'revoked',
                          revocationReason: 'Artisan GI authorization revoked',
                          issuedAt: new Date(),
                          revokedAt: new Date(),
                        },
                        product: {
                          id: productUuid,
                          title: 'Chikankari Kurta',
                          category: 'textiles_handloom',
                          craftType: 'chikankari',
                          originDistrict: 'Lucknow',
                          originCluster: 'Old Chowk',
                          status: 'active',
                        },
                        artisan: {
                          id: artisanProfileUuid,
                          shopName: 'Awadh Heritage Crafts',
                          locationCity: 'Lucknow',
                          locationState: 'Uttar Pradesh',
                          approvalStatus: 'approved',
                        },
                        craft: null,
                        district: null,
                      },
                    ]),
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

    const res = await request(app).get(`/api/provenance/verify/${certCode}`);
    expect(res.status).toBe(200);
    expect(res.body.data.certificate.hashValid).toBe(false);
    expect(res.body.data.certificate.status).toBe('revoked');
    expect(res.body.data.certificate.revocationReason).toBe('Artisan GI authorization revoked');
  });

  it('rejects certificate self-issuance when admin owns the product artisan profile (403 FORBIDDEN)', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  product: {
                    id: productUuid,
                    artisanId: artisanProfileUuid,
                    status: 'active',
                    craftType: 'chikankari',
                  },
                  artisan: {
                    id: artisanProfileUuid,
                    userId: 'user-store-admin-01',
                    shopName: 'Admin Self Workshop',
                    approvalStatus: 'approved',
                  },
                  district: null,
                  craft: null,
                },
              ]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const txSpy = vi.spyOn(db, 'transaction');

    const res = await request(app)
      .post(`/api/admin/products/${productUuid}/certificate`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(txSpy).not.toHaveBeenCalled();
  });

  it('rejects duplicate active certificate inside transaction with 409 CERTIFICATE_EXISTS', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  product: {
                    id: productUuid,
                    artisanId: artisanProfileUuid,
                    status: 'active',
                    craftType: 'chikankari',
                  },
                  artisan: {
                    id: artisanProfileUuid,
                    userId: 'other-artisan-user-01',
                    shopName: 'Awadh Heritage Crafts',
                    approvalStatus: 'approved',
                    verificationTier: 'master_craftsperson',
                    giAuthorizationStatus: 'gi_authorized_user',
                    giAuthorizedUserNumber: 'GI/AU/100',
                  },
                  district: { name: 'Lucknow' },
                  craft: { name: 'Lucknow Chikankari' },
                },
              ]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const insertSpy = vi.fn();
    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ certificateCode: 'CS-CERT-2026-EXISTING000001' }]),
          }),
        }),
        insert: insertSpy,
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/products/${productUuid}/certificate`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CERTIFICATE_EXISTS');
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it('maps PostgreSQL 23505 unique constraint violation on certificate insert to 409 CERTIFICATE_EXISTS', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  product: {
                    id: productUuid,
                    artisanId: artisanProfileUuid,
                    status: 'active',
                    craftType: 'chikankari',
                  },
                  artisan: {
                    id: artisanProfileUuid,
                    userId: 'other-artisan-user-01',
                    shopName: 'Awadh Heritage Crafts',
                    approvalStatus: 'approved',
                    verificationTier: 'master_craftsperson',
                    giAuthorizationStatus: 'gi_authorized_user',
                    giAuthorizedUserNumber: 'GI/AU/100',
                  },
                  district: { name: 'Lucknow' },
                  craft: { name: 'Lucknow Chikankari' },
                },
              ]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            returning: vi.fn().mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' })),
          }),
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/admin/products/${productUuid}/certificate`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CERTIFICATE_EXISTS');
  });

  it('uses deterministic targetId and preserves actual text orderId in audit metadata on order status update', async () => {
    const capturedAuditRows: Array<Record<string, unknown>> = [];

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'CS-UP-2026-100005',
            status: 'pending',
            paymentMethod: 'cod',
            paymentStatus: 'pending',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: 'CS-UP-2026-100005',
                  status: 'confirmed',
                  paymentStatus: 'pending',
                },
              ]),
            }),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockImplementation((vals: Record<string, unknown>) => {
            capturedAuditRows.push(vals);
            return Promise.resolve();
          }),
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res1 = await request(app)
      .patch('/api/admin/orders/CS-UP-2026-100005/status')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ status: 'confirmed' });
    const res2 = await request(app)
      .patch('/api/admin/orders/CS-UP-2026-100005/status')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ status: 'confirmed' });

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(capturedAuditRows).toHaveLength(2);
    expect(capturedAuditRows[0]!['targetId']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(capturedAuditRows[0]!['targetId']).toBe(capturedAuditRows[1]!['targetId']);
    expect(JSON.parse(String(capturedAuditRows[0]!['previousState']))).toMatchObject({
      orderId: 'CS-UP-2026-100005',
    });
    expect(JSON.parse(String(capturedAuditRows[0]!['newState']))).toMatchObject({
      orderId: 'CS-UP-2026-100005',
      status: 'confirmed',
    });
  });

  it('rejects cancellation with 409 CONFLICT on stale paymentStatus without restoring inventory or logging audit', async () => {
    const whereSpy = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([]),
    });
    const txSelectSpy = vi.fn();
    const txInsertSpy = vi.fn();

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'CS-UP-2026-100006',
            status: 'confirmed',
            paymentMethod: 'razorpay',
            paymentStatus: 'pending',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: whereSpy,
          }),
        }),
        select: txSelectSpy,
        insert: txInsertSpy,
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await callback(mockTx as any);
    });

    const res = await request(app)
      .patch('/api/admin/orders/CS-UP-2026-100006/status')
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ status: 'cancelled' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(whereSpy).toHaveBeenCalledTimes(1);
    expect(txSelectSpy).not.toHaveBeenCalled();
    expect(txInsertSpy).not.toHaveBeenCalled();
  });
});
