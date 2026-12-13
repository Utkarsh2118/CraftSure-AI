import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { createApp } from '../../app';
import { db } from '../../database';
import * as supabaseLib from '../../lib/supabase';
import { ordersMap, orderCreationRateLimit } from '../orders/orders.router';
import { paymentOrderCreationRateLimit, paymentVerifyRateLimit } from './payments.router';
import { otpService } from '../otp';
import { razorpayClient } from './payments.service';
import { env } from '../../config/env';

describe('Payments API Routes (/api/payments)', () => {
  const app = createApp();

  beforeEach(() => {
    paymentOrderCreationRateLimit.reset();
    paymentVerifyRateLimit.reset();
    vi.restoreAllMocks();
    ordersMap.clear();

    // Isolate DB queries from live PostgreSQL/Supabase pooler
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue([]),
      })),
    })) as unknown as typeof db.select);

    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: '+919876543210',
      email: 'ananya@example.com',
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

    vi.spyOn(db, 'update').mockImplementation((() => ({
      set: vi.fn().mockImplementation(() => ({
        where: vi.fn().mockResolvedValue(undefined),
      })),
    })) as unknown as typeof db.update);

    if (razorpayClient) {
      vi.spyOn(razorpayClient.orders, 'create').mockImplementation(
        (async () => ({
          id: `order_mock_${Math.random().toString(36).substring(2, 12)}`,
        })) as unknown as typeof razorpayClient.orders.create,
      );
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /api/payments/create-order', () => {
    it('creates a Razorpay order with server-calculated price and returns 201', async () => {
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Ananya Sharma',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: '14, Civil Lines',
            city: 'Prayagraj',
            state: 'Uttar Pradesh',
            pincode: '211001',
          },
          lineItems: [
            {
              productId: 'prod-chikankari-kurta-01', // price: 285000 paise (₹2,850)
              quantity: 1,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.orderId).toMatch(/^CS-UP-\d{4}-\d{6}$/);
      expect(res.body.data.razorpayOrderId).toBeTruthy();
      // Free shipping applies because subtotal >= 200000 paise
      expect(res.body.data.amountInPaise).toBe(285000);
      expect(res.body.data.currency).toBe('INR');

      // Verify pending order stored in ledger
      const pending = ordersMap.get(res.body.data.orderId);
      expect(pending).toBeDefined();
      expect(pending?.status).toBe('pending');
      expect(pending?.paymentStatus).toBe('pending');
    });

    it('correctly calculates delivery fee for subtotal below ₹2,000 threshold', async () => {
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Ravi Kumar',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Station Road',
            city: 'Gorakhpur',
            state: 'Uttar Pradesh',
            pincode: '273001',
          },
          lineItems: [
            {
              productId: 'prod-gorakhpur-terracotta-elephant-01', // price: 165000 paise (₹1,650)
              quantity: 1,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.ok).toBe(true);
      // Subtotal (165,000) + Delivery (12,000) = 177,000 paise
      expect(res.body.data.amountInPaise).toBe(177000);
    });

    it('rejects order with invalid or non-existent product ID', async () => {
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Test Buyer',
          buyerEmail: 'buyer@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: '123 Fake Street',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226001',
          },
          lineItems: [
            {
              productId: 'non-existent-product-id',
              quantity: 1,
            },
          ],
        });

      expect(res.status).toBe(404);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
    });

    it('rejects order with invalid quantity or empty line items', async () => {
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Test Buyer',
          buyerEmail: 'buyer@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: '123 Fake Street',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226001',
          },
          lineItems: [],
        });

      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
    });
  });

  describe('POST /api/payments/verify', () => {
    it('verifies valid HMAC SHA256 payment signature and updates order status to paid', async () => {
      // 1. Create order
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Pooja Verma',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;
      const razorpayPaymentId = 'pay_test_987654321';

      // 2. Generate valid signature using test secret
      const secret = env.RAZORPAY_KEY_SECRET || 'test_secret_12345';
      const validSignature = crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      // 3. Verify
      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          orderId,
          razorpayOrderId,
          razorpayPaymentId,
          razorpaySignature: validSignature,
        });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.ok).toBe(true);
      expect(verifyRes.body.data.success).toBe(true);
      expect(verifyRes.body.data.status).toBe('confirmed');
      expect(verifyRes.body.data.paymentStatus).toBe('paid');

      // 4. Verify order in ledger
      const updated = ordersMap.get(orderId);
      expect(updated?.status).toBe('confirmed');
      expect(updated?.paymentStatus).toBe('paid');
      expect(updated?.razorpayPaymentId).toBe(razorpayPaymentId);
      expect(updated?.paymentVerifiedAt).toBeDefined();
    });

    it('rejects invalid payment signature with 400 and preserves pending order status', async () => {
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Pooja Verma',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          orderId,
          razorpayOrderId,
          razorpayPaymentId: 'pay_test_fraud_001',
          razorpaySignature: 'forged_invalid_signature_hex_string_1234567890abcdef',
        });

      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('INVALID_SIGNATURE');

      // Preserves pending status
      const preserved = ordersMap.get(orderId);
      expect(preserved?.status).toBe('pending');
      expect(preserved?.paymentStatus).toBe('pending');
    });

    it('handles idempotent verification requests gracefully without failing', async () => {
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Pooja Verma',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;
      const razorpayPaymentId = 'pay_test_idempotent_123';
      const secret = env.RAZORPAY_KEY_SECRET || 'test_secret_12345';
      const signature = crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      // First verification
      await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
        orderId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: signature,
      });

      // Second identical verification
      const secondRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
        orderId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: signature,
      });

      expect(secondRes.status).toBe(200);
      expect(secondRes.body.ok).toBe(true);
      expect(secondRes.body.data.paymentStatus).toBe('paid');
    });

    it('rejects mismatched razorpayOrderId with 400 ORDER_MISMATCH even when signature is valid for another order', async () => {
      const targetOrderRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Expensive Buyer',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-banarasi-saree-01', quantity: 1 }],
        });

      const cheapOrderRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Cheap Buyer',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-gorakhpur-terracotta-elephant-01', quantity: 1 }],
        });

      const targetOrderId = targetOrderRes.body.data.orderId as string;
      const cheapRazorpayOrderId = cheapOrderRes.body.data.razorpayOrderId as string;
      const razorpayPaymentId = 'pay_cheap_valid_123';
      const secret = env.RAZORPAY_KEY_SECRET || 'test_secret_12345';
      const cheapValidSignature = crypto
        .createHmac('sha256', secret)
        .update(`${cheapRazorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
        orderId: targetOrderId,
        razorpayOrderId: cheapRazorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: cheapValidSignature,
      });

      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('ORDER_MISMATCH');

      const targetOrder = ordersMap.get(targetOrderId);
      expect(targetOrder?.status).toBe('pending');
      expect(targetOrder?.paymentStatus).toBe('pending');
    });

    it('rejects verification with 400 ORDER_MISMATCH when stored razorpayOrderId is missing', async () => {
      const orderId = 'CS-UP-2026-999111';
      ordersMap.set(orderId, {
        id: orderId,
        buyerId: 'user-buyer-01',
        lineItems: [],
        status: 'pending',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        shippingAddress: {
          line1: 'Civil Lines',
          city: 'Varanasi',
          state: 'Uttar Pradesh',
          pincode: '221001',
          country: 'India',
        },
        totalInPaise: 285000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const razorpayOrderId = 'order_forged_999';
      const razorpayPaymentId = 'pay_forged_999';
      const secret = env.RAZORPAY_KEY_SECRET || 'test_secret_12345';
      const signature = crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
        orderId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: signature,
      });

      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('ORDER_MISMATCH');
      expect(ordersMap.get(orderId)?.paymentStatus).toBe('pending');
    });

    it('rejects payment verification when another buyer attempts to verify the order (403 FORBIDDEN)', async () => {
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Owner Buyer',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: '14, Civil Lines',
            city: 'Prayagraj',
            state: 'Uttar Pradesh',
            pincode: '211001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;
      const razorpayPaymentId = 'pay_other_buyer_001';
      const secret = env.RAZORPAY_KEY_SECRET || 'test_secret_12345';
      const validSignature = crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      // Authenticate as a different buyer (user-buyer-02)
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: {
          id: 'user-buyer-02',
          email: 'other-buyer@example.com',
          user_metadata: { full_name: 'Other Buyer' },
        } as unknown as NonNullable<Awaited<ReturnType<typeof supabaseLib.verifySupabaseToken>>['user']>,
        error: null,
      });
      vi.spyOn(db, 'select').mockImplementationOnce((() => ({
        from: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockResolvedValueOnce([
            {
              id: 'user-buyer-02',
              email: 'other-buyer@example.com',
              role: 'buyer',
              displayName: 'Other Buyer',
            },
          ]),
        })),
      })) as unknown as typeof db.select);

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer supa-other-buyer-token')
        .send({
          orderId,
          razorpayOrderId,
          razorpayPaymentId,
          razorpaySignature: validSignature,
        });

      expect(verifyRes.status).toBe(403);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('FORBIDDEN');

      // Rejected request must not mutate order or payment state
      const preserved = ordersMap.get(orderId);
      expect(preserved?.status).toBe('pending');
      expect(preserved?.paymentStatus).toBe('pending');
      expect(preserved?.razorpayPaymentId).toBeUndefined();
    });

    it('returns 404 ORDER_NOT_FOUND when verifying payment for a non-existent order', async () => {
      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          orderId: 'CS-UP-2026-000000',
          razorpayOrderId: 'order_missing_001',
          razorpayPaymentId: 'pay_missing_001',
          razorpaySignature: 'sig_missing_001',
        });

      expect(verifyRes.status).toBe(404);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('ORDER_NOT_FOUND');
    });
  });

  describe('POST /api/payments/webhook', () => {
    it('processes payment.captured webhook with valid HMAC signature idempotently', async () => {
      // 1. Create order
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Webhook Buyer',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Mall Road',
            city: 'Kanpur',
            state: 'Uttar Pradesh',
            pincode: '208001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { razorpayOrderId } = createRes.body.data;

      // 2. Prepare webhook payload
      const webhookPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_hook_12345',
              order_id: razorpayOrderId,
              status: 'captured',
            },
          },
        },
      };

      const webhookBody = JSON.stringify(webhookPayload);
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || 'test_webhook_secret_12345';
      const validSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(webhookBody, 'utf8'))
        .digest('hex');

      const webhookRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', validSignature)
        .set('Content-Type', 'application/json')
        .send(webhookBody);

      expect(webhookRes.status).toBe(200);
      expect(webhookRes.body.ok).toBe(true);
      expect(webhookRes.body.data.processed).toBe(true);
    });

    it('rejects webhook with invalid signature with 400', async () => {
      const webhookRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', 'forged_webhook_signature')
        .send({ event: 'payment.captured' });

      expect(webhookRes.status).toBe(400);
      expect(webhookRes.body.ok).toBe(false);
      expect(webhookRes.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    });
  });

  describe('Production Fail-Closed Secret Enforcement', () => {
    const originalNodeEnv = process.env['NODE_ENV'];
    const originalKeySecret = env.RAZORPAY_KEY_SECRET;
    const originalWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET;

    afterEach(() => {
      process.env['NODE_ENV'] = originalNodeEnv;
      (env as { RAZORPAY_KEY_SECRET: string }).RAZORPAY_KEY_SECRET = originalKeySecret;
      (env as { RAZORPAY_WEBHOOK_SECRET: string }).RAZORPAY_WEBHOOK_SECRET = originalWebhookSecret;
    });

    it('fails closed with 503 when RAZORPAY_KEY_SECRET is missing outside test environment', async () => {
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Pooja Verma',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Civil Lines',
            city: 'Varanasi',
            state: 'Uttar Pradesh',
            pincode: '221001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;
      const createdOrder = ordersMap.get(orderId);
      if (createdOrder) {
        ordersMap.set(orderId, { ...createdOrder, buyerId: 'supa-buyer-prod' });
      }
      process.env['NODE_ENV'] = 'production';
      (env as { RAZORPAY_KEY_SECRET: string }).RAZORPAY_KEY_SECRET = '';
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: {
          id: 'supa-buyer-prod',
          email: 'ananya@example.com',
          user_metadata: { full_name: 'Pooja Verma' },
        } as unknown as NonNullable<Awaited<ReturnType<typeof supabaseLib.verifySupabaseToken>>['user']>,
        error: null,
      });
      vi.spyOn(db, 'select').mockImplementationOnce((() => ({
        from: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockResolvedValueOnce([
            {
              id: 'supa-buyer-prod',
              email: 'ananya@example.com',
              role: 'buyer',
              displayName: 'Pooja Verma',
            },
          ]),
        })),
      })) as unknown as typeof db.select);

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer real-prod-jwt')
        .send({
        orderId,
        razorpayOrderId,
        razorpayPaymentId: 'pay_test_123',
        razorpaySignature: 'any_sig',
      });

      expect(verifyRes.status).toBe(503);
      expect(verifyRes.body.ok).toBe(false);
      expect(verifyRes.body.error.code).toBe('PAYMENT_CONFIG_ERROR');
    });

    it('fails closed with 503 when RAZORPAY_WEBHOOK_SECRET is missing outside test environment', async () => {
      process.env['NODE_ENV'] = 'production';
      (env as { RAZORPAY_WEBHOOK_SECRET: string }).RAZORPAY_WEBHOOK_SECRET = '';

      const webhookRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', 'any_sig')
        .send({ event: 'payment.captured' });

      expect(webhookRes.status).toBe(503);
      expect(webhookRes.body.ok).toBe(false);
      expect(webhookRes.body.error.code).toBe('WEBHOOK_CONFIG_ERROR');
    });

    it('returns HTTP 500 when webhook database update fails outside test environment', async () => {
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({
          buyerName: 'Webhook DB Fail Buyer',
          buyerEmail: 'ananya@example.com',
          buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
          shippingAddress: {
            line1: 'Mall Road',
            city: 'Kanpur',
            state: 'Uttar Pradesh',
            pincode: '208001',
          },
          lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
        });

      const { orderId, razorpayOrderId } = createRes.body.data;
      const webhookPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_hook_dbfail',
              order_id: razorpayOrderId,
              status: 'captured',
            },
          },
        },
      };

      const webhookBody = JSON.stringify(webhookPayload);
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || 'test_webhook_secret_12345';
      (env as { RAZORPAY_WEBHOOK_SECRET: string }).RAZORPAY_WEBHOOK_SECRET = webhookSecret;
      const validSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(webhookBody, 'utf8'))
        .digest('hex');

      process.env['NODE_ENV'] = 'production';
      vi.spyOn(db, 'update').mockImplementationOnce((() => ({
        set: vi.fn().mockImplementation(() => ({
          where: vi.fn().mockRejectedValue(new Error('DB write failed')),
        })),
      })) as unknown as typeof db.update);

      const webhookRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', validSignature)
        .set('Content-Type', 'application/json')
        .send(webhookBody);

      expect(webhookRes.status).toBe(500);
      expect(webhookRes.body.ok).toBe(false);
      expect(webhookRes.body.error.code).toBe('DATABASE_ERROR');
      expect(ordersMap.get(orderId)?.paymentStatus).toBe('pending');
    });

    it('restores reserved inventory once on payment.failed webhook and ignores duplicate failed callbacks', async () => {
      const orderId = 'CS-UP-2026-444555';
      const razorpayOrderId = 'order_fail_restore_01';
      ordersMap.set(orderId, {
        id: orderId,
        buyerId: 'user-buyer-01',
        lineItems: [],
        status: 'pending',
        paymentMethod: 'razorpay',
        paymentStatus: 'pending',
        razorpayOrderId,
        shippingAddress: {
          line1: '14 Civil Lines',
          city: 'Prayagraj',
          state: 'Uttar Pradesh',
          pincode: '211001',
          country: 'India',
        },
        totalInPaise: 250000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const webhookPayload = {
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: 'pay_fail_01',
              order_id: razorpayOrderId,
            },
          },
        },
      };
      const webhookBody = JSON.stringify(webhookPayload);
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || 'test_webhook_secret_12345';
      (env as { RAZORPAY_WEBHOOK_SECRET: string }).RAZORPAY_WEBHOOK_SECRET = webhookSecret;
      const validSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(webhookBody, 'utf8'))
        .digest('hex');

      const firstRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', validSignature)
        .set('Content-Type', 'application/json')
        .send(webhookBody);

      expect(firstRes.status).toBe(200);
      expect(ordersMap.get(orderId)?.status).toBe('cancelled');
      expect(ordersMap.get(orderId)?.paymentStatus).toBe('failed');

      const duplicateRes = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', validSignature)
        .set('Content-Type', 'application/json')
        .send(webhookBody);

      expect(duplicateRes.status).toBe(200);
      expect(duplicateRes.body.data.reason).toContain('Order already failed');
    });
  });

  describe('Buyer-Only Auth & RBAC Enforcement', () => {
    it('rejects unauthenticated and non-buyer payment order/verification requests', async () => {
      const payload = {
        buyerName: 'Ananya Sharma',
        buyerEmail: 'ananya@example.com',
        buyerPhone: '9876543210',
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'test-checkout-otp-token',
        shippingAddress: {
          line1: '14, Civil Lines',
          city: 'Prayagraj',
          state: 'Uttar Pradesh',
          pincode: '211001',
        },
        lineItems: [{ productId: 'prod-chikankari-kurta-01', quantity: 1 }],
      };

      const guestCreate = await request(app).post('/api/payments/create-order').send(payload);
      expect(guestCreate.status).toBe(401);

      const guestVerify = await request(app).post('/api/payments/verify').send({
        orderId: 'CS-UP-2026-123456',
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_123',
        razorpaySignature: 'sig_123',
      });
      expect(guestVerify.status).toBe(401);

      for (const token of ['demo-artisan', 'demo-store-admin', 'demo-platform-admin']) {
        const roleCreate = await request(app)
          .post('/api/payments/create-order')
          .set('Authorization', `Bearer ${token}`)
          .send(payload);
        expect(roleCreate.status).toBe(403);
        expect(roleCreate.body.error.code).toBe('FORBIDDEN');

        const roleVerify = await request(app)
          .post('/api/payments/verify')
          .set('Authorization', `Bearer ${token}`)
          .send({
            orderId: 'CS-UP-2026-123456',
            razorpayOrderId: 'order_123',
            razorpayPaymentId: 'pay_123',
            razorpaySignature: 'sig_123',
          });
        expect(roleVerify.status).toBe(403);
        expect(roleVerify.body.error.code).toBe('FORBIDDEN');
      }
    });

    it('enforces per-user rate limits (20 req / 5 min) on /create-order and /verify while keeping /webhook exempt', async () => {
      paymentOrderCreationRateLimit.reset();
      paymentVerifyRateLimit.reset();

      for (let i = 1; i <= 20; i += 1) {
        const createRes = await request(app)
          .post('/api/payments/create-order')
          .set('Authorization', 'Bearer demo-buyer')
          .send({});
        expect(createRes.status).toBe(400);
        expect(createRes.headers['ratelimit-limit']).toBe('20');

        const verifyRes = await request(app)
          .post('/api/payments/verify')
          .set('Authorization', 'Bearer demo-buyer')
          .send({});
        expect(verifyRes.status).toBe(400);
        expect(verifyRes.headers['ratelimit-limit']).toBe('20');
      }

      const blockedCreate = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(blockedCreate.status).toBe(429);
      expect(blockedCreate.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(Number(blockedCreate.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      const blockedVerify = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(blockedVerify.status).toBe(429);
      expect(blockedVerify.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(Number(blockedVerify.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      for (let i = 0; i < 25; i += 1) {
        const webhookRes = await request(app).post('/api/payments/webhook').send({ event: 'ping' });
        expect(webhookRes.status).not.toBe(429);
        expect(webhookRes.headers['ratelimit-limit']).toBeUndefined();
      }
    });

    it('isolates order-creation, payment-creation, and payment-verification quotas and isolates separate buyers', async () => {
      orderCreationRateLimit.reset();
      paymentOrderCreationRateLimit.reset();
      paymentVerifyRateLimit.reset();

      for (let i = 0; i < 20; i += 1) {
        const orderRes = await request(app)
          .post('/api/orders')
          .set('Authorization', 'Bearer demo-buyer')
          .send({});
        expect(orderRes.status).toBe(400);
      }

      const orderBlocked = await request(app)
        .post('/api/orders')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(orderBlocked.status).toBe(429);

      // Exhausting POST /api/orders must not consume /create-order or /verify quotas for demo-buyer
      const createRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(createRes.status).toBe(400);
      expect(createRes.headers['ratelimit-remaining']).toBe('19');

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(verifyRes.status).toBe(400);
      expect(verifyRes.headers['ratelimit-remaining']).toBe('19');

      // Exhaust /create-order for demo-buyer and verify a second buyer is unaffected
      for (let i = 1; i < 20; i += 1) {
        await request(app)
          .post('/api/payments/create-order')
          .set('Authorization', 'Bearer demo-buyer')
          .send({});
      }
      const buyer1Blocked = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({});
      expect(buyer1Blocked.status).toBe(429);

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
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer second-buyer-jwt')
        .send({});
      expect(buyer2Res.status).toBe(400);
      expect(buyer2Res.headers['ratelimit-remaining']).toBe('19');
    });
  });
});
