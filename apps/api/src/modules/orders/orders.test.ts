import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db, artisanProfilesTable, productsTable, ordersTable, orderItemsTable } from '../../database';
import * as supabaseLib from '../../lib/supabase';
import { DEMO_TOKENS } from '../../middleware/authenticate';
import { paymentsService } from '../payments/payments.service';
import { otpService } from '../otp';
import { ordersMap, orderCreationRateLimit } from './orders.router';

describe('Orders API routes with PostgreSQL Persistence & Security', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    orderCreationRateLimit.reset();
    vi.restoreAllMocks();
    ordersMap.clear();

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockImplementation(() => ({
          orderBy: vi.fn().mockResolvedValue([]),
          then: (resolve: (v: unknown[]) => void) => Promise.resolve([]).then(resolve),
        })),
        orderBy: vi.fn().mockResolvedValue([]),
      })),
    })) as unknown as typeof db.select);

    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: '+919876543210',
      email: 'ananya@example.in',
      userId: 'user-buyer-01',
    });

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        insert: vi.fn().mockImplementation(() => ({
          values: vi.fn().mockImplementation(() =>
            Object.assign(Promise.resolve(undefined), {
              onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
            }),
          ),
        })),
      };
      return await callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('rejects order with invalid PIN code or missing fields', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'A',
        buyerEmail: 'invalid-email',
        shippingAddress: {
          line1: '123',
          city: 'Varanasi',
          pincode: '123', // invalid PIN
        },
        lineItems: [],
      });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toBeDefined();
  });

  it('rejects order with empty items or negative price', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Rahul Verma',
      buyerEmail: 'ananya@example.in',
      buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
      shippingAddress: {
        line1: '10, Station Road',
        city: 'Lucknow',
        pincode: '226001',
      },
      lineItems: [
        {
          productId: 'prod-01',
          quantity: 1,
          snapshotPriceInPaise: -500, // Negative price invalid
          snapshotTitle: 'Invalid Item',
        },
      ],
    });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('creates an order with integer paise totals and returns 201', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          state: 'Uttar Pradesh',
          pincode: '211001',
          country: 'India',
        },
        lineItems: [
          {
            productId: 'prod-chikankari-kurta-01',
            quantity: 2,
            snapshotPriceInPaise: 285000,
            snapshotTitle: 'Hand-embroidered Mulmul Chikankari Kurta',
          },
        ],
        paymentMethod: 'cod',
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.id).toMatch(/^CS-UP-/);
    // 2 * 285,000 = 570,000 paise (>= 200,000 so free delivery)
    expect(res.body.data.totalInPaise).toBe(570000);
    expect(res.body.data.lineItems).toHaveLength(1);

    // Unauthenticated GET /api/orders/:id must return 401
    const unauthGetRes = await request(app).get(`/api/orders/${res.body.data.id}`);
    expect(unauthGetRes.status).toBe(401);
  });

  it('ignores forged client snapshotPriceInPaise and calculates authoritative server price', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          state: 'Uttar Pradesh',
          pincode: '211001',
          country: 'India',
        },
        lineItems: [
          {
            productId: 'prod-chikankari-kurta-01', // Authoritative price: 285,000 paise
            quantity: 1,
            snapshotPriceInPaise: 1, // Forged 1 paisa price attempt
            snapshotTitle: 'Forged Item',
          },
        ],
        paymentMethod: 'cod',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.totalInPaise).toBe(285000);
    expect(res.body.data.lineItems[0].snapshotPriceInPaise).toBe(285000);
    expect(res.body.data.buyerId).toBe('user-buyer-01');
  });

  it('rejects unknown productId on POST /api/orders with 404', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          pincode: '211001',
        },
        lineItems: [{ productId: 'non-existent-product', quantity: 1 }],
      });

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('rejects duplicate product lines whose combined quantity exceeds available stock', async () => {
    // prod-banarasi-saree-01 has stockCount: 3; two lines of 2 each total 4 > 3
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          pincode: '211001',
        },
        lineItems: [
          { productId: 'prod-banarasi-saree-01', quantity: 2 },
          { productId: 'prod-banarasi-saree-01', quantity: 2 },
        ],
        paymentMethod: 'cod',
      });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('rejects direct unpaid UPI and Card order creation on POST /api/orders with 400 PAYMENT_REQUIRED', async () => {
    for (const method of ['upi', 'card'] as const) {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Ananya Sharma',
          buyerEmail: 'ananya@example.in',
          buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: '14, Civil Lines',
            city: 'Prayagraj',
            pincode: '211001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
          paymentMethod: method,
        });

      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('PAYMENT_REQUIRED');
    }
  });

  it('returns HTTP 500 when database persistence fails in production rather than faking 201', async () => {
    process.env['NODE_ENV'] = 'production';
    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'supa-buyer-prod',
        email: 'ananya@example.in',
        user_metadata: { full_name: 'Ananya Sharma' },
      } as unknown as NonNullable<Awaited<ReturnType<typeof supabaseLib.verifySupabaseToken>>['user']>,
      error: null,
    });
    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValueOnce([
          {
            id: 'supa-buyer-prod',
            email: 'ananya@example.in',
            role: 'buyer',
            displayName: 'Ananya Sharma',
          },
        ]),
      })),
    })) as unknown as typeof db.select);
    vi.spyOn(paymentsService, 'getAuthoritativeProduct').mockResolvedValueOnce({
      id: 'prod-chikankari-kurta-01',
      title: 'Hand-Embroidered Lucknowi Chikankari Kurta',
      priceInPaise: 380000,
      imageUrl: null,
      stockCount: 12,
      status: 'active',
    });
    vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('DB connection lost'));

    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer real-prod-jwt')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          pincode: '211001',
        },
        lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
      });

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_ERROR');
  });

  it('correctly calculates delivery fee for orders below 200,000 paise threshold', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Amitabh Kumar',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: 'Plot 42, Gomti Nagar',
          city: 'Lucknow',
          pincode: '226010',
        },
        lineItems: [
          {
            productId: 'prod-gorakhpur-terracotta-elephant-01',
            quantity: 1,
          },
        ],
      });

    expect(res.status).toBe(201);
    // 165,000 + 12,000 delivery fee = 177,000 paise
    expect(res.body.data.totalInPaise).toBe(177000);
  });

  it('rejects unauthenticated GET /api/orders with 401', async () => {
    const res = await request(app).get('/api/orders');
    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('allows authenticated buyer to list and view only their own orders, blocking cross-user access with 403', async () => {
    const createRes = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          pincode: '211001',
        },
        lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
      });

    const orderId = createRes.body.data.id as string;

    // Owner can list and view
    const listRes = await request(app)
      .get('/api/orders')
      .set('Authorization', 'Bearer demo-buyer');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(orderId);

    const getRes = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.id).toBe(orderId);

    // Different user cannot view another buyer's order
    const crossUserListRes = await request(app)
      .get('/api/orders')
      .set('Authorization', 'Bearer demo-artisan');
    expect(crossUserListRes.status).toBe(200);
    expect(crossUserListRes.body.data).toHaveLength(0);

    const crossUserGetRes = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', 'Bearer demo-artisan');
    expect(crossUserGetRes.status).toBe(403);
    expect(crossUserGetRes.body.error.code).toBe('FORBIDDEN');

    // Platform admin can view; store_admin is restricted to store-scoped endpoints
    const storeAdminGetRes = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', 'Bearer demo-store-admin');
    expect(storeAdminGetRes.status).toBe(403);

    const adminGetRes = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', 'Bearer demo-platform-admin');
    expect(adminGetRes.status).toBe(200);
    expect(adminGetRes.body.data.id).toBe(orderId);
  });

  it('returns 404 for non-existent order ID when authenticated', async () => {
    const res = await request(app)
      .get('/api/orders/CS-UP-NONEXISTENT-999')
      .set('Authorization', 'Bearer demo-buyer');
    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
  });

  it('rejects concurrent COD order when atomic PostgreSQL stock reservation returns no row (400 INSUFFICIENT_STOCK)', async () => {
    const productUuid = '10000000-0000-4000-8000-000000000077';
    vi.spyOn(paymentsService, 'getAuthoritativeProduct').mockResolvedValueOnce({
      id: productUuid,
      title: 'Limited Brass Urn',
      priceInPaise: 250000,
      imageUrl: null,
      stockCount: 1,
      status: 'active',
    });

    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: '+919876543210',
      email: 'ananya@example.in',
      userId: 'user-buyer-01',
    });

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };
      return await callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.in',
        buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          pincode: '211001',
        },
        lineItems: [{ productId: productUuid, quantity: 1 }],
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('allows owner to cancel confirmed order and blocks cross-buyer or shipped cancellation', async () => {
    const orderId = 'CS-UP-2026-888111';
    ordersMap.set(orderId, {
      id: orderId,
      buyerId: 'user-buyer-01',
      lineItems: [
        {
          productId: 'prod-chikankari-kurta-01',
          quantity: 1,
          snapshotPriceInPaise: 285000,
          snapshotTitle: 'Kurta',
          snapshotImageUrl: null,
        },
      ],
      status: 'confirmed',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      shippingAddress: {
        line1: '14 Civil Lines',
        city: 'Prayagraj',
        state: 'Uttar Pradesh',
        pincode: '211001',
        country: 'India',
      },
      totalInPaise: 285000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const forbiddenRes = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', 'Bearer demo-artisan');
    expect(forbiddenRes.status).toBe(403);

    const cancelRes = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');

    const secondCancelRes = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(secondCancelRes.status).toBe(400);
    expect(secondCancelRes.body.error.code).toBe('INVALID_ORDER_STATE');

    const paidOrderId = 'CS-UP-2026-888222';
    ordersMap.set(paidOrderId, {
      id: paidOrderId,
      buyerId: 'user-buyer-01',
      lineItems: [],
      status: 'confirmed',
      paymentMethod: 'razorpay',
      paymentStatus: 'paid',
      shippingAddress: {
        line1: '14 Civil Lines',
        city: 'Prayagraj',
        state: 'Uttar Pradesh',
        pincode: '211001',
        country: 'India',
      },
      totalInPaise: 285000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const paidCancelRes = await request(app)
      .post(`/api/orders/${paidOrderId}/cancel`)
      .set('Authorization', 'Bearer demo-buyer');
    expect(paidCancelRes.status).toBe(400);
    expect(paidCancelRes.body.error.code).toBe('REFUND_REQUIRED');
  });

  it('rejects unauthenticated and non-buyer POST /api/orders requests with 401 and 403', async () => {
    const payload = {
      buyerName: 'Ananya Sharma',
      buyerEmail: 'ananya@example.in',
      buyerPhone: '9876543210',
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'test-checkout-otp-token',
      shippingAddress: {
        line1: '14, Civil Lines',
        city: 'Prayagraj',
        pincode: '211001',
      },
      lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
      paymentMethod: 'cod',
    };

    const guestRes = await request(app).post('/api/orders').send(payload);
    expect(guestRes.status).toBe(401);
    expect(guestRes.body.error.code).toBe('UNAUTHORIZED');

    for (const token of ['demo-artisan', 'demo-store-admin', 'demo-platform-admin']) {
      const roleRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send(payload);
      expect(roleRes.status).toBe(403);
      expect(roleRes.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('enforces per-user rate limit (20 req / 5 min) on POST /api/orders', async () => {
    orderCreationRateLimit.reset();

    for (let i = 1; i <= 20; i += 1) {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(res.status).toBe(400);
      expect(res.headers['ratelimit-limit']).toBe('20');
      expect(res.headers['ratelimit-remaining']).toBe(String(20 - i));
    }

    const blocked = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'user-buyer-02',
        email: 'buyer2@example.in',
        email_confirmed_at: '2026-01-01T00:00:00.000Z',
        user_metadata: { full_name: 'Buyer Two' },
      } as unknown as NonNullable<Awaited<ReturnType<typeof supabaseLib.verifySupabaseToken>>['user']>,
      error: null,
    });
    vi.spyOn(db, 'select').mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'user-buyer-02',
            email: 'buyer2@example.in',
            emailVerified: true,
            emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
            role: 'buyer',
            displayName: 'Buyer Two',
            phone: null,
            phoneVerified: false,
            phoneVerifiedAt: null,
          },
        ]),
      }),
    } as unknown as ReturnType<typeof db.select>);

    const buyer2Res = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer second-buyer-jwt')
      .send({});
    expect(buyer2Res.status).toBe(400);
    expect(buyer2Res.headers['ratelimit-remaining']).toBe('19');
  });

  describe('Artisan Order APIs (/api/orders/artisan/mine & /api/orders/artisan/:id/status)', () => {
    const artisanAUserUuid = '11111111-1111-4111-8111-111111111111';
    const artisanAProfileUuid = '22222222-2222-4222-8222-222222222222';
    const prodAUuid = '33333333-3333-4333-8333-333333333333';
    const prodBUuid = '44444444-4444-4444-8444-444444444444';

    beforeEach(() => {
      DEMO_TOKENS['demo-artisan-uuid'] = {
        id: artisanAUserUuid,
        email: 'artisan.a@craftsure.ai',
        role: 'artisan',
        displayName: 'Artisan A',
      };
    });

    it('rejects unauthenticated (401) and non-artisan roles (403) on artisan order endpoints', async () => {
      const unauthGet = await request(app).get('/api/orders/artisan/mine');
      expect(unauthGet.status).toBe(401);

      const unauthPatch = await request(app)
        .patch('/api/orders/artisan/CS-UP-2026-100001/status')
        .send({ status: 'shipped' });
      expect(unauthPatch.status).toBe(401);

      for (const token of ['demo-buyer', 'demo-store-admin', 'demo-platform-admin']) {
        const getRes = await request(app)
          .get('/api/orders/artisan/mine')
          .set('Authorization', `Bearer ${token}`);
        expect(getRes.status).toBe(403);

        const patchRes = await request(app)
          .patch('/api/orders/artisan/CS-UP-2026-100001/status')
          .set('Authorization', `Bearer ${token}`)
          .send({ status: 'shipped' });
        expect(patchRes.status).toBe(403);
      }
    });

    it('filters multi-artisan orders to own items and omits sensitive buyer PII on GET /api/orders/artisan/mine', async () => {
      let orderItemsCall = 0;
      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: (table: unknown) => {
          if (table === artisanProfilesTable) {
            return {
              where: vi.fn().mockResolvedValue([
                { id: artisanAProfileUuid, userId: artisanAUserUuid, approvalStatus: 'approved' },
              ]),
            };
          }
          if (table === productsTable) {
            return { where: vi.fn().mockResolvedValue([{ id: prodAUuid }]) };
          }
          if (table === orderItemsTable) {
            orderItemsCall += 1;
            if (orderItemsCall === 1) {
              return { where: vi.fn().mockResolvedValue([{ orderId: 'CS-UP-2026-MULTI' }]) };
            }
            return {
              where: vi.fn().mockResolvedValue([
                {
                  orderId: 'CS-UP-2026-MULTI',
                  productId: prodAUuid,
                  quantity: 2,
                  snapshotPriceInPaise: 150000,
                  snapshotTitle: 'Artisan A Shawl',
                  snapshotImageUrl: null,
                },
                {
                  orderId: 'CS-UP-2026-MULTI',
                  productId: prodBUuid,
                  quantity: 1,
                  snapshotPriceInPaise: 90000,
                  snapshotTitle: 'Artisan B Brass Lamp',
                  snapshotImageUrl: null,
                },
              ]),
            };
          }
          if (table === ordersTable) {
            return {
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    id: 'CS-UP-2026-MULTI',
                    buyerId: 'buyer-secret-uuid',
                    buyerName: 'Ananya Sharma',
                    buyerEmail: 'secret@example.in',
                    buyerPhone: '+919999999999',
                    status: 'confirmed',
                    paymentMethod: 'cod',
                    paymentStatus: 'pending',
                    shippingAddressLine1: '14 Civil Lines',
                    shippingCity: 'Prayagraj',
                    shippingState: 'Uttar Pradesh',
                    shippingPincode: '211001',
                    shippingCountry: 'India',
                    totalInPaise: 390000,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                ]),
              }),
            };
          }
          return { where: vi.fn().mockResolvedValue([]) };
        },
      })) as unknown as typeof db.select);

      const res = await request(app)
        .get('/api/orders/artisan/mine')
        .set('Authorization', 'Bearer demo-artisan-uuid');

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      const order = res.body.data.items[0];
      expect(order.lineItems).toHaveLength(1);
      expect(order.lineItems[0].productId).toBe(prodAUuid);
      expect(order.artisanSubtotalInPaise).toBe(300000);
      expect(order.isMultiArtisanOrder).toBe(true);
      expect(order).not.toHaveProperty('buyerEmail');
      expect(order).not.toHaveProperty('buyerPhone');
      expect(order).not.toHaveProperty('buyerId');
      expect(order.shippingDestination.city).toBe('Prayagraj');
    });

    it('rejects paymentStatus tampering and multi-artisan whole-order shipping with 400/409', async () => {
      const invalidPayload = await request(app)
        .patch('/api/orders/artisan/CS-UP-2026-MULTI/status')
        .set('Authorization', 'Bearer demo-artisan-uuid')
        .send({ status: 'shipped', paymentStatus: 'paid' });
      expect(invalidPayload.status).toBe(400);

      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: (table: unknown) => {
          if (table === artisanProfilesTable) {
            return {
              where: vi.fn().mockResolvedValue([
                { id: artisanAProfileUuid, userId: artisanAUserUuid, approvalStatus: 'approved' },
              ]),
            };
          }
          if (table === ordersTable) {
            return {
              where: vi.fn().mockResolvedValue([
                {
                  id: 'CS-UP-2026-MULTI',
                  status: 'confirmed',
                  paymentMethod: 'cod',
                  paymentStatus: 'pending',
                },
              ]),
            };
          }
          if (table === orderItemsTable) {
            return {
              where: vi.fn().mockResolvedValue([
                { orderId: 'CS-UP-2026-MULTI', productId: prodAUuid },
                { orderId: 'CS-UP-2026-MULTI', productId: prodBUuid },
              ]),
            };
          }
          if (table === productsTable) {
            return { where: vi.fn().mockResolvedValue([{ id: prodAUuid }]) };
          }
          return { where: vi.fn().mockResolvedValue([]) };
        },
      })) as unknown as typeof db.select);

      const multiRes = await request(app)
        .patch('/api/orders/artisan/CS-UP-2026-MULTI/status')
        .set('Authorization', 'Bearer demo-artisan-uuid')
        .send({ status: 'shipped' });
      expect(multiRes.status).toBe(409);
      expect(multiRes.body.error.code).toBe('MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT');
    });

    it('allows shipping a single-artisan confirmed COD order and blocks cross-artisan orders (403)', async () => {
      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: (table: unknown) => {
          if (table === artisanProfilesTable) {
            return {
              where: vi.fn().mockResolvedValue([
                { id: artisanAProfileUuid, userId: artisanAUserUuid, approvalStatus: 'approved' },
              ]),
            };
          }
          if (table === ordersTable) {
            return {
              where: vi.fn().mockResolvedValue([
                {
                  id: 'CS-UP-2026-OTHER',
                  status: 'confirmed',
                  paymentMethod: 'cod',
                  paymentStatus: 'pending',
                },
              ]),
            };
          }
          if (table === orderItemsTable) {
            return {
              where: vi.fn().mockResolvedValue([{ orderId: 'CS-UP-2026-OTHER', productId: prodBUuid }]),
            };
          }
          if (table === productsTable) {
            return { where: vi.fn().mockResolvedValue([{ id: prodAUuid }]) };
          }
          return { where: vi.fn().mockResolvedValue([]) };
        },
      })) as unknown as typeof db.select);

      const crossRes = await request(app)
        .patch('/api/orders/artisan/CS-UP-2026-OTHER/status')
        .set('Authorization', 'Bearer demo-artisan-uuid')
        .send({ status: 'shipped' });
      expect(crossRes.status).toBe(403);

      vi.restoreAllMocks();
      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: (table: unknown) => {
          if (table === artisanProfilesTable) {
            return {
              where: vi.fn().mockResolvedValue([
                { id: artisanAProfileUuid, userId: artisanAUserUuid, approvalStatus: 'approved' },
              ]),
            };
          }
          if (table === ordersTable) {
            return {
              where: vi.fn().mockResolvedValue([
                {
                  id: 'CS-UP-2026-SINGLE',
                  status: 'confirmed',
                  paymentMethod: 'cod',
                  paymentStatus: 'pending',
                },
              ]),
            };
          }
          if (table === orderItemsTable) {
            return {
              where: vi.fn().mockResolvedValue([{ orderId: 'CS-UP-2026-SINGLE', productId: prodAUuid }]),
            };
          }
          if (table === productsTable) {
            return { where: vi.fn().mockResolvedValue([{ id: prodAUuid }]) };
          }
          return { where: vi.fn().mockResolvedValue([]) };
        },
      })) as unknown as typeof db.select);

      const now = new Date();
      vi.spyOn(db, 'transaction').mockImplementation((async (cb: (tx: unknown) => Promise<unknown>) => {
        const fakeTx = {
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  { id: 'CS-UP-2026-SINGLE', status: 'shipped', updatedAt: now },
                ]),
              }),
            }),
          }),
          insert: vi.fn().mockReturnValue({
            values: vi.fn().mockResolvedValue(undefined),
          }),
        };
        return cb(fakeTx);
      }) as unknown as typeof db.transaction);

      const shipRes = await request(app)
        .patch('/api/orders/artisan/CS-UP-2026-SINGLE/status')
        .set('Authorization', 'Bearer demo-artisan-uuid')
        .send({ status: 'shipped' });

      expect(shipRes.status).toBe(200);
      expect(shipRes.body.ok).toBe(true);
      expect(shipRes.body.data.status).toBe('shipped');
    });
  });
});
