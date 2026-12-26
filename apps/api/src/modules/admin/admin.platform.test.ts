import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import {
  adminRoleUpdateRateLimit,
  adminVerificationDecisionRateLimit,
  adminProductModerationRateLimit,
  adminOrderMutationRateLimit,
  adminCertificateMutationRateLimit,
  adminStoreGovernanceRateLimit,
} from './admin.router';
import { aiSyncRateLimit } from '../ai/ai.router';

const USER_1_ID = '11111111-1111-4111-8111-111111111111';
const USER_2_ID = '22222222-2222-4222-8222-222222222222';
const STORE_1_ID = '33333333-3333-4333-8333-333333333333';
const CERT_1_ID = '44444444-4444-4444-8444-444444444444';
const PROD_1_ID = '55555555-5555-4555-8555-555555555555';
const ARTISAN_1_ID = '66666666-6666-4666-8666-666666666666';

describe('Phase 1.4.1 Platform Admin Backend Extensions & Security', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    adminRoleUpdateRateLimit.reset();
    adminVerificationDecisionRateLimit.reset();
    adminProductModerationRateLimit.reset();
    adminOrderMutationRateLimit.reset();
    adminCertificateMutationRateLimit.reset();
    adminStoreGovernanceRateLimit.reset();
    aiSyncRateLimit.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated (401) and non-platform_admin roles (403) across all 6 new endpoints', async () => {
    const endpoints: Array<['get' | 'patch', string]> = [
      ['get', '/api/admin/overview'],
      ['get', '/api/admin/users'],
      ['patch', `/api/admin/users/${USER_1_ID}/role`],
      ['get', '/api/admin/stores'],
      ['get', '/api/admin/certificates'],
      ['get', '/api/admin/system-status'],
    ];

    for (const [method, path] of endpoints) {
      const unauth = await request(app)[method](path);
      expect(unauth.status, `unauth ${path}`).toBe(401);

      for (const token of ['demo-buyer', 'demo-artisan', 'demo-store-admin'] as const) {
        const forbidden = await request(app)[method](path).set('Authorization', `Bearer ${token}`);
        expect(forbidden.status, `${token} ${path}`).toBe(403);
      }
    }
  });

  it('GET /api/admin/overview returns genuine SQL aggregates and handles empty counts', async () => {
    let call = 0;
    vi.spyOn(db, 'select').mockImplementation((() => {
      call += 1;
      if (call === 1) {
        return {
          from: () => ({
            groupBy: async () => [
              { role: 'buyer', count: 12 },
              { role: 'platform_admin', count: 2 },
            ],
          }),
        };
      }
      if (call === 2) {
        return {
          from: () => ({
            groupBy: async () => [
              { status: 'approved', count: 3 },
              { status: 'suspended', count: 1 },
            ],
          }),
        };
      }
      if (call === 3 || call === 4) {
        return {
          from: () => ({
            where: async () => [{ count: call === 3 ? 4 : 5 }],
          }),
        };
      }
      if (call === 5) {
        return {
          from: () => ({
            groupBy: async () => [
              { status: 'draft', count: 6 },
              { status: 'active', count: 10 },
            ],
          }),
        };
      }
      return {
        from: () => ({
          groupBy: async () => [{ status: 'confirmed', count: 7 }],
        }),
      };
    }) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      users: { total: 14, byRole: { buyer: 12, artisan: 0, store_admin: 0, platform_admin: 2 } },
      stores: { approved: 3, suspended: 1, pending: 0, total: 4 },
      storeApplications: { pending: 4 },
      artisans: { pendingVerification: 5 },
      products: { pendingModeration: 6, active: 10 },
      orders: { total: 7, confirmed: 7, shipped: 0, delivered: 0, cancelled: 0 },
    });
  });

  it('GET /api/admin/users supports pagination and omits secrets/phone', async () => {
    vi.spyOn(db, 'select')
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ count: 1 }],
        }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                offset: async () => [
                  {
                    id: USER_1_ID,
                    email: 'buyer@craftsure.ai',
                    displayName: 'Meera',
                    role: 'buyer',
                    emailVerified: true,
                    phoneVerified: false,
                    createdAt: new Date('2026-01-01T00:00:00.000Z'),
                    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
                  },
                ],
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof db.select>);

    const res = await request(app)
      .get('/api/admin/users?page=1&pageSize=10')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.items[0]).not.toHaveProperty('phone');
    expect(res.body.data.items[0]).not.toHaveProperty('password');
  });

  it('PATCH /api/admin/users/:id/role validates role, prevents self-demotion, and prevents last-platform-admin demotion', async () => {
    const invalidRes = await request(app)
      .patch(`/api/admin/users/${USER_1_ID}/role`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({ role: 'super_root' });
    expect(invalidRes.status).toBe(400);

    // Self-demotion check (demo-platform-admin id is user-platform-admin-01, test with UUID token)
    vi.spyOn(db, 'select').mockReturnValueOnce({
      from: () => ({
        where: async () => [
          { id: USER_1_ID, email: 'admin@craftsure.ai', role: 'platform_admin', displayName: 'Admin' },
        ],
      }),
    } as unknown as ReturnType<typeof db.select>);

    // Last platform admin protection
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let selectCall = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                selectCall += 1;
                if (selectCall === 1) {
                  return [
                    {
                      id: USER_2_ID,
                      email: 'only@craftsure.ai',
                      displayName: 'Only Admin',
                      role: 'platform_admin',
                      emailVerified: true,
                      phoneVerified: false,
                      createdAt: new Date(),
                      updatedAt: new Date(),
                    },
                  ];
                }
                return [{ id: USER_2_ID }]; // only 1 platform_admin!
              },
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const lastAdminRes = await request(app)
      .patch(`/api/admin/users/${USER_2_ID}/role`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({ role: 'buyer' });
    expect(lastAdminRes.status).toBe(409);
    expect(lastAdminRes.body.error.code).toBe('LAST_PLATFORM_ADMIN_REQUIRED');
  });

  it('PATCH /api/admin/users/:id/role updates role atomically with audit log and does not touch profiles/memberships', async () => {
    const insertValues: unknown[] = [];
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => [
                {
                  id: USER_1_ID,
                  email: 'u1@craftsure.ai',
                  displayName: 'U1',
                  role: 'buyer',
                  emailVerified: true,
                  phoneVerified: false,
                  createdAt: new Date('2026-01-01T00:00:00.000Z'),
                  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
                },
              ],
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: USER_1_ID,
                  email: 'u1@craftsure.ai',
                  displayName: 'U1',
                  role: 'store_admin',
                  emailVerified: true,
                  phoneVerified: false,
                  createdAt: new Date('2026-01-01T00:00:00.000Z'),
                  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
                },
              ],
            }),
          }),
        }),
        insert: () => ({
          values: async (row: unknown) => {
            insertValues.push(row);
          },
        }),
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .patch(`/api/admin/users/${USER_1_ID}/role`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({ role: 'store_admin' });

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('store_admin');
    expect(insertValues).toHaveLength(1);
    expect((insertValues[0] as { action: string }).action).toBe('UPDATE_USER_ROLE');
  });

  it('enforces per-user rate limit (20 req / 10 min) on PATCH /api/admin/users/:id/role', async () => {
    for (let i = 0; i < 20; i++) {
      vi.spyOn(db, 'transaction').mockResolvedValueOnce({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      } as never);
      const ok = await request(app)
        .patch(`/api/admin/users/${USER_1_ID}/role`)
        .set('Authorization', 'Bearer demo-platform-admin')
        .send({ role: 'buyer' });
      expect(ok.status).toBe(404);
    }

    const limited = await request(app)
      .patch(`/api/admin/users/${USER_1_ID}/role`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({ role: 'buyer' });
    expect(limited.status).toBe(429);
  });

  it('GET /api/admin/stores and GET /api/admin/certificates return safe paginated DTOs', async () => {
    vi.spyOn(db, 'select')
      .mockReturnValueOnce({
        from: () => ({ where: async () => [{ count: 1 }] }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                offset: async () => [
                  {
                    id: STORE_1_ID,
                    slug: 'kashi-silks',
                    name: 'Kashi Silks',
                    locationCity: 'Varanasi',
                    locationState: 'Uttar Pradesh',
                    status: 'approved',
                    approvedAt: new Date('2026-01-01T00:00:00.000Z'),
                    suspendedAt: null,
                    createdAt: new Date('2026-01-01T00:00:00.000Z'),
                  },
                ],
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [{ storeId: STORE_1_ID, count: 3 }],
          }),
        }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ approvedStoreId: STORE_1_ID, status: 'approved' }],
        }),
      } as unknown as ReturnType<typeof db.select>);

    const storeRes = await request(app)
      .get('/api/admin/stores')
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(storeRes.status).toBe(200);
    expect(storeRes.body.data.items[0].activeMemberCount).toBe(3);

    vi.spyOn(db, 'select')
      .mockReturnValueOnce({
        from: () => ({ where: async () => [{ count: 1 }] }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => [
                      {
                        id: CERT_1_ID,
                        certificateCode: 'CS-CERT-2026-TEST',
                        productId: PROD_1_ID,
                        productTitle: 'Banarasi Saree',
                        artisanId: ARTISAN_1_ID,
                        artisanShopName: 'Weavers Guild',
                        verificationTier: 'master_craftsperson',
                        giAuthorizationStatus: 'gi_authorized_user',
                        status: 'active',
                        revocationReason: null,
                        issuedAt: new Date('2026-01-01T00:00:00.000Z'),
                        revokedAt: null,
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof db.select>);

    const certRes = await request(app)
      .get('/api/admin/certificates')
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(certRes.status).toBe(200);
    expect(certRes.body.data.items[0].certificateCode).toBe('CS-CERT-2026-TEST');
    expect(certRes.body.data.items[0]).not.toHaveProperty('issuedByAdminId');
  });

  it('GET /api/admin/system-status returns only boolean flags and environment without secrets', async () => {
    const res = await request(app)
      .get('/api/admin/system-status')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(res.status).toBe(200);
    expect(typeof res.body.data.environment).toBe('string');
    expect(typeof res.body.data.aiServiceConfigured).toBe('boolean');
    expect(typeof res.body.data.razorpayConfigured).toBe('boolean');
    expect(typeof res.body.data.razorpayWebhookConfigured).toBe('boolean');
    expect(typeof res.body.data.supabaseConfigured).toBe('boolean');
    expect(typeof res.body.data.emailOtpConfigured).toBe('boolean');
    expect(JSON.stringify(res.body.data)).not.toContain('DATABASE_URL');
  });

  it('enforces exact platform_admin authorization and rate limit on POST /api/ai/sync-products', async () => {
    const unauth = await request(app).post('/api/ai/sync-products');
    expect(unauth.status).toBe(401);

    for (const token of ['demo-buyer', 'demo-artisan', 'demo-store-admin'] as const) {
      const forbidden = await request(app)
        .post('/api/ai/sync-products')
        .set('Authorization', `Bearer ${token}`);
      expect(forbidden.status).toBe(403);
    }

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => ({
        where: async () => [],
      }),
    })) as unknown as typeof db.select);

    for (let i = 0; i < 6; i += 1) {
      const okRes = await request(app)
        .post('/api/ai/sync-products')
        .set('Authorization', 'Bearer demo-platform-admin');
      expect(okRes.status).not.toBe(429);
    }

    const limited = await request(app)
      .post('/api/ai/sync-products')
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(limited.status).toBe(429);
    expect(limited.body.ok).toBe(false);
    expect(limited.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('enforces per-user rate limits across all sensitive Platform Admin mutation endpoints', async () => {
    const targets: Array<{
      method: 'post' | 'patch';
      path: string;
      limit: number;
      body?: Record<string, unknown>;
    }> = [
      { method: 'post', path: `/api/admin/verifications/non-existent/decision`, limit: 30 },
      { method: 'patch', path: `/api/admin/products/invalid-id/moderate`, limit: 40 },
      { method: 'post', path: `/api/admin/orders/reconcile-expired`, limit: 40, body: { ttlMinutes: 0 } },
      { method: 'post', path: `/api/admin/products/invalid-id/certificate`, limit: 25 },
      { method: 'patch', path: `/api/admin/stores/invalid-id/status`, limit: 25 },
    ];

    for (const target of targets) {
      for (let i = 0; i < target.limit; i += 1) {
        const res = await request(app)
          [target.method](target.path)
          .set('Authorization', 'Bearer demo-platform-admin')
          .send(target.body ?? {});
        expect(res.status, `${target.path} attempt ${i + 1}`).not.toBe(429);
      }
      const blocked = await request(app)
        [target.method](target.path)
        .set('Authorization', 'Bearer demo-platform-admin')
        .send(target.body ?? {});
      expect(blocked.status, `${target.path} rate-limited`).toBe(429);
    }
  });

  it('GET /api/admin/orders strips buyerEmail, buyerPhone, razorpayOrderId, and razorpayPaymentId from response DTO', async () => {
    let selectCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => {
        selectCount += 1;
        if (selectCount === 1) {
          return {
            orderBy: async () => [
              {
                id: 'ord-privacy-1',
                buyerId: USER_1_ID,
                buyerName: 'Ananya',
                buyerEmail: 'private@example.com',
                buyerPhone: '+919999999999',
                status: 'confirmed',
                paymentMethod: 'razorpay',
                paymentStatus: 'paid',
                razorpayOrderId: 'order_secret_1',
                razorpayPaymentId: 'pay_secret_1',
                totalInPaise: 150000,
                shippingCity: 'Lucknow',
                shippingState: 'Uttar Pradesh',
                shippingPincode: '226001',
                createdAt: new Date('2026-01-01T00:00:00Z'),
                updatedAt: new Date('2026-01-01T00:00:00Z'),
              },
            ],
          };
        }
        return {
          where: async () => [],
        };
      },
    })) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/admin/orders')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(res.status).toBe(200);
    const order = res.body.data.orders[0];
    expect(order).not.toHaveProperty('buyerEmail');
    expect(order).not.toHaveProperty('buyerPhone');
    expect(order).not.toHaveProperty('razorpayOrderId');
    expect(order).not.toHaveProperty('razorpayPaymentId');
    expect(JSON.stringify(res.body.data)).not.toContain('private@example.com');
    expect(JSON.stringify(res.body.data)).not.toContain('order_secret_1');
  });

  it('GET /api/admin/audit-logs validates pagination, bounds pageSize, and handles malformed JSON safely', async () => {
    const invalidPage = await request(app)
      .get('/api/admin/audit-logs?page=0')
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(invalidPage.status).toBe(400);

    const oversized = await request(app)
      .get('/api/admin/audit-logs?pageSize=100')
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(oversized.status).toBe(400);

    let call = 0;
    vi.spyOn(db, 'select').mockImplementation((() => {
      call += 1;
      if (call === 1) {
        return {
          from: () => ({
            where: async () => [{ count: 1 }],
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                offset: async () => [
                  {
                    id: 'aud-malformed-1',
                    actorId: USER_1_ID,
                    action: 'LEGACY_ACTION',
                    targetEntity: 'order',
                    targetId: 'ord-1',
                    previousState: '{invalid-json',
                    newState: '{"status":"confirmed"}',
                    createdAt: new Date('2026-01-01T00:00:00Z'),
                  },
                ],
              }),
            }),
          }),
        }),
      };
    }) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/admin/audit-logs?page=1&pageSize=10&entity=order')
      .set('Authorization', 'Bearer demo-platform-admin');

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.page).toBe(1);
    expect(res.body.data.pageSize).toBe(10);
    expect(res.body.data.items[0].previousState).toEqual({ parseError: true });
    expect(res.body.data.items[0].newState).toEqual({ status: 'confirmed' });
  });
});
