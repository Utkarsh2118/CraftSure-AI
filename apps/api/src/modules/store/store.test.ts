import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';

const STORE_A_ID = '11111111-1111-4111-8111-111111111111';
const STORE_B_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_STORE_B_ID = '33333333-3333-4333-8333-333333333333';
const PRODUCT_ARTISAN_1_ID = '44444444-4444-4444-8444-444444444444';
const PRODUCT_ARTISAN_2_ID = '55555555-5555-4555-8555-555555555555';
const LISTING_A_ID = '66666666-6666-4666-8666-666666666666';
const LISTING_B_ID = '77777777-7777-4777-8777-777777777777';
const AUTH_ID = '88888888-8888-4888-8888-888888888888';
const ARTISAN_ID = '99999999-9999-4999-8999-999999999999';
const APP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function mockStoreAuthSelect(
  memberRole: 'owner' | 'manager' | 'staff',
  memberStatus: 'active' | 'inactive' | 'revoked' = 'active',
  storeStatus: 'approved' | 'suspended' | 'pending' = 'approved',
) {
  return {
    from: () => ({
      innerJoin: () => ({
        where: () => ({
          limit: async () => [{ storeStatus, memberRole, memberStatus }],
        }),
      }),
    }),
  };
}

describe('Phase 1.3.4 Store Admin Backend Security & Tenant Isolation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const res = await request(app).get(`/api/store/${STORE_A_ID}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('2. rejects authenticated users without store membership (403) and returns empty /me', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      }),
    } as unknown as ReturnType<typeof db.select>);

    const meRes = await request(app)
      .get('/api/store/me')
      .set('Authorization', 'Bearer demo-buyer');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data).toEqual([]);

    vi.spyOn(db, 'select').mockReturnValueOnce({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
    } as unknown as ReturnType<typeof db.select>);

    const storeRes = await request(app)
      .get(`/api/store/${STORE_A_ID}`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(storeRes.status).toBe(403);
  });

  it('3. rejects inactive or revoked store membership with 403 FORBIDDEN', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'revoked', 'approved') as unknown as ReturnType<typeof db.select>,
    );

    const res = await request(app)
      .get(`/api/store/${STORE_A_ID}`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('4. rejects suspended or unapproved stores with 403 STORE_NOT_ACTIVE', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'suspended') as unknown as ReturnType<typeof db.select>,
    );

    const res = await request(app)
      .get(`/api/store/${STORE_A_ID}`)
      .set('Authorization', 'Bearer demo-store-admin');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('STORE_NOT_ACTIVE');
  });

  it('5. blocks cross-store product modification with 403 FORBIDDEN', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );

    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                // First for('share'): stores -> second: store_members -> third: products (owned by STORE_B_ID)
                return [];
              },
            }),
          }),
        }),
      };
      // Provide deterministic sequential responses for stores, store_members, products
      let call = 0;
      tx.select = () =>
        ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                if (call === 2) return [{ id: 'mem-1', memberRole: 'owner', status: 'active' }];
                return [
                  {
                    id: PRODUCT_STORE_B_ID,
                    ownerType: 'store',
                    ownerStoreId: STORE_B_ID,
                    artisanId: null,
                  },
                ];
              },
            }),
          }),
        }) as never;
      return cb(tx as never);
    });

    const res = await request(app)
      .patch(`/api/store/${STORE_A_ID}/products/${PRODUCT_STORE_B_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ title: 'Hijacked Title' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('6. blocks cross-store inventory adjustments with 403 FORBIDDEN', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );

    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let call = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                if (call === 2) return [{ id: 'mem-1', memberRole: 'owner', status: 'active' }];
                return [{ id: LISTING_B_ID, storeId: STORE_B_ID, stockCount: 10 }];
              },
              limit: async () => [],
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .patch(`/api/store/${STORE_A_ID}/inventory/${LISTING_B_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ delta: -1, reason: 'manual_adjustment', idempotencyKey: 'idem-cross-store-1' });

    expect(res.status).toBe(403);
  });

  it('7. blocks store staff from owner/manager operations (products, listings, members, authorizations, settings)', async () => {
    for (const [method, path, body] of [
      ['post', `/api/store/${STORE_A_ID}/products`, {}],
      ['post', `/api/store/${STORE_A_ID}/listings`, {}],
      ['get', `/api/store/${STORE_A_ID}/members`, undefined],
      ['get', `/api/store/${STORE_A_ID}/authorizations`, undefined],
      ['patch', `/api/store/${STORE_A_ID}/settings`, { name: 'New Name' }],
    ] as const) {
      vi.spyOn(db, 'select').mockReturnValueOnce(
        mockStoreAuthSelect('staff', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
      );
      const req = request(app)[method](path).set('Authorization', 'Bearer demo-store-admin');
      const res = body ? await req.send(body) : await req;
      expect(res.status).toBe(403);
    }
  });

  it('8. fails closed inside transaction when membership is revoked mid-request', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );

    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let call = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                // Membership revoked between middleware check and transaction lock!
                return [{ id: 'mem-1', memberRole: 'owner', status: 'revoked' }];
              },
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .patch(`/api/store/${STORE_A_ID}/settings`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ name: 'Should Fail' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('9-12. enforces artisan consent presence, active status, non-expiry, and product-specific scope', async () => {
    const scenarios = [
      {
        name: 'missing authorizationId',
        body: { productId: PRODUCT_ARTISAN_1_ID, storePriceInPaise: 250000, stockCount: 5 },
        authRow: null,
        expectedStatus: 403,
        expectedCode: 'AUTHORIZATION_REQUIRED',
      },
      {
        name: 'revoked authorization',
        body: {
          productId: PRODUCT_ARTISAN_1_ID,
          authorizationId: AUTH_ID,
          storePriceInPaise: 250000,
          stockCount: 5,
        },
        authRow: {
          id: AUTH_ID,
          artisanId: ARTISAN_ID,
          storeId: STORE_A_ID,
          productId: null,
          status: 'revoked',
          artisanConsentedAt: new Date(),
          artisanConsentActorId: 'user-artisan-01',
          expiresAt: null,
        },
        expectedStatus: 403,
        expectedCode: 'AUTHORIZATION_INACTIVE',
      },
      {
        name: 'expired authorization',
        body: {
          productId: PRODUCT_ARTISAN_1_ID,
          authorizationId: AUTH_ID,
          storePriceInPaise: 250000,
          stockCount: 5,
        },
        authRow: {
          id: AUTH_ID,
          artisanId: ARTISAN_ID,
          storeId: STORE_A_ID,
          productId: null,
          status: 'active',
          artisanConsentedAt: new Date(),
          artisanConsentActorId: 'user-artisan-01',
          expiresAt: new Date('2020-01-01T00:00:00.000Z'),
        },
        expectedStatus: 403,
        expectedCode: 'AUTHORIZATION_INACTIVE',
      },
      {
        name: 'product-specific scope mismatch',
        body: {
          productId: PRODUCT_ARTISAN_2_ID,
          authorizationId: AUTH_ID,
          storePriceInPaise: 250000,
          stockCount: 5,
        },
        authRow: {
          id: AUTH_ID,
          artisanId: ARTISAN_ID,
          storeId: STORE_A_ID,
          productId: PRODUCT_ARTISAN_1_ID,
          status: 'active',
          artisanConsentedAt: new Date(),
          artisanConsentActorId: 'user-artisan-01',
          expiresAt: null,
        },
        expectedStatus: 403,
        expectedCode: 'AUTHORIZATION_SCOPE_MISMATCH',
      },
    ];

    for (const s of scenarios) {
      vi.spyOn(db, 'select').mockReturnValueOnce(
        mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
      );

      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
        let call = 0;
        const tx = {
          select: () => ({
            from: () => ({
              where: () => ({
                for: async () => {
                  call += 1;
                  if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                  if (call === 2) return [{ id: 'mem-1', memberRole: 'owner', status: 'active' }];
                  if (s.authRow && call === 3) return [s.authRow];
                  return [
                    {
                      id: s.body.productId,
                      ownerType: 'artisan',
                      ownerStoreId: null,
                      artisanId: ARTISAN_ID,
                    },
                  ];
                },
              }),
            }),
          }),
        };
        return cb(tx as never);
      });

      const res = await request(app)
        .post(`/api/store/${STORE_A_ID}/listings`)
        .set('Authorization', 'Bearer demo-store-admin')
        .send(s.body);

      expect(res.status, s.name).toBe(s.expectedStatus);
      expect(res.body.error.code, s.name).toBe(s.expectedCode);
    }
  });

  it('13. rejects attempts to overwrite artisan ownership or spoof GI fields on store products', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );

    const strictRes = await request(app)
      .patch(`/api/store/${STORE_A_ID}/products/${PRODUCT_ARTISAN_1_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ ownerType: 'store', isGiCraftItem: true });
    expect(strictRes.status).toBe(400);

    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('owner', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let call = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                if (call === 2) return [{ id: 'mem-1', memberRole: 'owner', status: 'active' }];
                return [
                  {
                    id: PRODUCT_ARTISAN_1_ID,
                    ownerType: 'artisan',
                    ownerStoreId: null,
                    artisanId: ARTISAN_ID,
                  },
                ];
              },
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const artisanOwnedRes = await request(app)
      .patch(`/api/store/${STORE_A_ID}/products/${PRODUCT_ARTISAN_1_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ title: 'Attempted Overwrite' });
    expect(artisanOwnedRes.status).toBe(403);
  });

  it('14-15. restricts store application decisions & platform admin endpoints strictly to platform_admin', async () => {
    const storeAdminAppRes = await request(app)
      .post(`/api/admin/store-applications/${APP_ID}/decision`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ decision: 'approve' });
    expect(storeAdminAppRes.status).toBe(403);

    const storeAdminVerifRes = await request(app)
      .get('/api/admin/verifications')
      .set('Authorization', 'Bearer demo-store-admin');
    expect(storeAdminVerifRes.status).toBe(403);

    const platformAdminStoreRes = await request(app)
      .get(`/api/store/${STORE_A_ID}`)
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(platformAdminStoreRes.status).toBe(403);
  });

  it('16. omits buyer PII, payment gateway IDs, and unrelated stores from GET /api/store/:storeId/orders', async () => {
    vi.spyOn(db, 'select')
      .mockReturnValueOnce(
        mockStoreAuthSelect('staff', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
      )
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  itemId: 'item-1',
                  orderId: 'CS-UP-2026-0001',
                  productId: PRODUCT_STORE_B_ID,
                  storeProductId: LISTING_A_ID,
                  quantity: 2,
                  snapshotPriceInPaise: 150000,
                  snapshotLineSubtotalInPaise: 300000,
                  snapshotTitle: 'Banarasi Stole',
                  snapshotImageUrl: null,
                  snapshotOwnerType: 'store',
                  fulfillmentStatus: 'confirmed',
                  orderStatus: 'confirmed',
                  paymentMethod: 'cod',
                  paymentStatus: 'pending',
                  buyerName: 'Meera Verma',
                  shippingCity: 'Varanasi',
                  shippingState: 'Uttar Pradesh',
                  shippingPincode: '221001',
                  shippingCountry: 'India',
                  orderCreatedAt: new Date('2026-01-01T00:00:00.000Z'),
                  orderUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
                },
              ],
            }),
          }),
        }),
      } as unknown as ReturnType<typeof db.select>)
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ orderId: 'CS-UP-2026-0001' }],
        }),
      } as unknown as ReturnType<typeof db.select>);

    const res = await request(app)
      .get(`/api/store/${STORE_A_ID}/orders`)
      .set('Authorization', 'Bearer demo-store-admin');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const order = res.body.data[0];
    expect(order.storeSubtotalInPaise).toBe(300000);
    expect(order.isMultiStoreOrder).toBe(true);
    expect(order).not.toHaveProperty('buyerId');
    expect(order).not.toHaveProperty('buyerEmail');
    expect(order).not.toHaveProperty('buyerPhone');
    expect(order).not.toHaveProperty('razorpayOrderId');
    expect(order).not.toHaveProperty('razorpayPaymentId');
    expect(order.shippingDestination).not.toHaveProperty('line1');
  });

  it('17-18. prevents duplicate inventory idempotency keys (409) and negative stock (400)', async () => {
    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('staff', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let call = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                return [{ id: 'mem-1', memberRole: 'staff', status: 'active' }];
              },
              limit: async () => [{ id: 'existing-ledger-1' }],
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const dupRes = await request(app)
      .patch(`/api/store/${STORE_A_ID}/inventory/${LISTING_A_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ delta: 5, reason: 'restock', idempotencyKey: 'idem-dup-key-123' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    vi.spyOn(db, 'select').mockReturnValueOnce(
      mockStoreAuthSelect('staff', 'active', 'approved') as unknown as ReturnType<typeof db.select>,
    );
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      let call = 0;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => {
                call += 1;
                if (call === 1) return [{ id: STORE_A_ID, status: 'approved' }];
                if (call === 2) return [{ id: 'mem-1', memberRole: 'staff', status: 'active' }];
                return [{ id: LISTING_A_ID, storeId: STORE_A_ID, stockCount: 2 }];
              },
              limit: async () => [],
            }),
          }),
        }),
      };
      return cb(tx as never);
    });

    const negRes = await request(app)
      .patch(`/api/store/${STORE_A_ID}/inventory/${LISTING_A_ID}`)
      .set('Authorization', 'Bearer demo-store-admin')
      .send({ delta: -5, reason: 'manual_adjustment', idempotencyKey: 'idem-neg-key-123' });
    expect(negRes.status).toBe(400);
    expect(negRes.body.error.code).toBe('NEGATIVE_STOCK_NOT_ALLOWED');
  });

  it('19. approves store application without automatically promoting global users.role', async () => {
    const updateSpy = vi.fn(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: APP_ID, status: 'approved', approvedStoreId: STORE_A_ID }],
        }),
      }),
    }));

    vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: async () => [
                {
                  id: APP_ID,
                  applicantUserId: 'user-buyer-01',
                  proposedSlug: 'kashi-silk-emporium',
                  proposedName: 'Kashi Silk Emporium',
                  description: 'Heritage silks',
                  districtId: null,
                  locationCity: 'Varanasi',
                  locationState: 'Uttar Pradesh',
                  status: 'pending',
                },
              ],
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            returning: async () => [{ id: STORE_A_ID, status: 'approved' }],
          }),
        }),
        update: updateSpy,
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .post(`/api/admin/store-applications/${APP_ID}/decision`)
      .set('Authorization', 'Bearer demo-platform-admin')
      .send({ decision: 'approve' });

    expect(res.status).toBe(200);
    // updateSpy is called ONLY once (for storeApplicationsTable), NEVER for usersTable!
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });
});
