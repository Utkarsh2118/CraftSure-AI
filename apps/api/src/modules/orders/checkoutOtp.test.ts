import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import { OtpError, otpService } from '../otp';
import { razorpayClient } from '../payments/payments.service';
import { ordersMap } from './orders.router';

describe('Checkout Email OTP & Order/Payment Enforcement (/api/orders, /api/payments)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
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
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('blocks unauthenticated and non-buyer requests to checkout-otp endpoints', async () => {
    expect((await request(app).post('/api/orders/checkout-otp/send').send({})).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/orders/checkout-otp/send')
          .set('Authorization', 'Bearer demo-artisan')
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/orders/checkout-otp/verify')
          .set('Authorization', 'Bearer demo-store-admin')
          .send({ challengeId: '00000000-0000-4000-8000-000000000099', otp: '123456' })
      ).status,
    ).toBe(403);
  });

  it('rejects alternate email/phone injection and unverified account email on checkout-otp/send', async () => {
    for (const badBody of [
      { email: 'attacker@evil.com' },
      { buyerEmail: 'attacker@evil.com' },
      { phone: '+919999999999' },
      { buyerPhone: '+919999999999' },
    ]) {
      const altRes = await request(app)
        .post('/api/orders/checkout-otp/send')
        .set('Authorization', 'Bearer demo-buyer')
        .send(badBody);
      expect(altRes.status).toBe(400);
      expect(altRes.body.error.code).toBe('ALTERNATE_DESTINATION_NOT_ALLOWED');
    }

    vi.spyOn(otpService, 'sendOtp').mockRejectedValueOnce(
      new OtpError('A verified email address is required before checkout.', 'EMAIL_NOT_VERIFIED', 403),
    );
    const unverifiedRes = await request(app)
      .post('/api/orders/checkout-otp/send')
      .set('Authorization', 'Bearer demo-buyer')
      .send({});
    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    vi.spyOn(otpService, 'sendOtp').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000055',
      email: 'ananya@example.in',
      maskedEmail: 'a***a@example.in',
      phone: null,
      expiresAt: '2026-12-10T10:05:00.000Z',
    });
    const okSendRes = await request(app)
      .post('/api/orders/checkout-otp/send')
      .set('Authorization', 'Bearer demo-buyer')
      .send({});
    expect(okSendRes.status).toBe(200);
    expect(okSendRes.body.data).toEqual({
      challengeId: '00000000-0000-4000-8000-000000000055',
      maskedEmail: 'a***a@example.in',
      expiresAt: '2026-12-10T10:05:00.000Z',
    });
    expect(okSendRes.body.data.maskedPhone).toBeUndefined();
  });

  it('issues checkoutOtpToken on valid checkout OTP verification and rejects wrong user/purpose', async () => {
    vi.spyOn(otpService, 'verifyOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000055',
      email: 'ananya@example.in',
      phone: null,
      verificationToken: 'checkout-tok-1',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });

    const okRes = await request(app)
      .post('/api/orders/checkout-otp/verify')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ challengeId: '00000000-0000-4000-8000-000000000055', otp: '123456' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.verified).toBe(true);
    expect(okRes.body.data.checkoutOtpToken).toBe('checkout-tok-1');

    vi.spyOn(otpService, 'verifyOtp').mockRejectedValueOnce(
      new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400),
    );
    const badRes = await request(app)
      .post('/api/orders/checkout-otp/verify')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ challengeId: '00000000-0000-4000-8000-000000000055', otp: '123456' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('OTP_INVALID');
  });

  it('blocks POST /api/orders and POST /api/payments/create-order when checkout OTP token is missing, invalid/expired/reused, cross-user, or email mismatches', async () => {
    const basePayload = {
      buyerName: 'Ananya Sharma',
      buyerEmail: 'ananya@example.in',
      buyerPhone: '9876543210',
      shippingAddress: {
        line1: '14, Hazratganj',
        city: 'Lucknow',
        pincode: '226001',
      },
      lineItems: [{ productId: 'prod-gorakhpur-terracotta-elephant-01', quantity: 1 }],
    };

    // 1. Missing token
    const missingOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, paymentMethod: 'cod' });
    expect(missingOrderRes.status).toBe(400);
    expect(missingOrderRes.body.error.code).toBe('VALIDATION_ERROR');

    const missingPayRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send(basePayload);
    expect(missingPayRes.status).toBe(400);
    expect(missingPayRes.body.error.code).toBe('VALIDATION_ERROR');

    // Mock db.transaction so consumeVerificationToken runs inside it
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
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    // 2. Expired / invalid / reused / cross-user token -> must NOT create order
    vi.spyOn(otpService, 'consumeVerificationToken').mockRejectedValue(
      new OtpError('Verification session is invalid, expired, or already used.', 'OTP_TOKEN_INVALID', 400),
    );

    const badOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        paymentMethod: 'cod',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'expired-or-reused',
      });
    expect(badOrderRes.status).toBe(400);
    expect(badOrderRes.body.error.code).toBe('OTP_TOKEN_INVALID');
    expect(ordersMap.size).toBe(0);

    const badPayRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'expired-or-reused',
      });
    expect(badPayRes.status).toBe(400);
    expect(badPayRes.body.error.code).toBe('OTP_TOKEN_INVALID');
    expect(ordersMap.size).toBe(0);

    // 3. Alternate checkout email injection -> 403 EMAIL_MISMATCH
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: null,
      email: 'ananya@example.in',
      userId: 'user-buyer-01',
    });

    const altEmailOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        buyerEmail: 'attacker@evil.com',
        paymentMethod: 'cod',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'valid-token',
      });
    expect(altEmailOrderRes.status).toBe(403);
    expect(altEmailOrderRes.body.error.code).toBe('EMAIL_MISMATCH');
    expect(ordersMap.size).toBe(0);

    const altEmailPayRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        buyerEmail: 'attacker@evil.com',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'valid-token',
      });
    expect(altEmailPayRes.status).toBe(403);
    expect(altEmailPayRes.body.error.code).toBe('EMAIL_MISMATCH');
    expect(ordersMap.size).toBe(0);
  });

  it('never invokes razorpayClient.orders.create on invalid, expired, reused, or email-mismatched OTP and allows at most one concurrent request', async () => {
    const rzpCreateSpy = razorpayClient
      ? vi.spyOn(razorpayClient.orders, 'create').mockResolvedValue({
          id: 'order_rzp_should_not_run',
        } as never)
      : null;

    const basePayload = {
      buyerName: 'Ananya Sharma',
      buyerEmail: 'ananya@example.in',
      buyerPhone: '9876543210',
      shippingAddress: {
        line1: '14, Hazratganj',
        city: 'Lucknow',
        pincode: '226001',
      },
      lineItems: [{ productId: 'prod-gorakhpur-terracotta-elephant-01', quantity: 1 }],
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'tok-test',
    };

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
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    // Invalid / Expired / Reused OTP -> Razorpay never called
    for (const errCode of ['OTP_INVALID', 'OTP_EXPIRED', 'OTP_TOKEN_INVALID'] as const) {
      vi.spyOn(otpService, 'consumeVerificationToken').mockRejectedValueOnce(
        new OtpError('Rejected OTP', errCode, 400),
      );
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send(basePayload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(errCode);
    }

    // Email mismatch -> Razorpay never called
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: null,
      email: 'ananya@example.in',
      userId: 'user-buyer-01',
    });
    const mismatchRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerEmail: 'attacker@evil.com' });
    expect(mismatchRes.status).toBe(403);
    expect(mismatchRes.body.error.code).toBe('EMAIL_MISMATCH');

    if (rzpCreateSpy) {
      expect(rzpCreateSpy).not.toHaveBeenCalled();
    }

    // Concurrent reuse: only 1st consumeVerificationToken succeeds, 2nd fails -> at most 1 order created
    let consumed = false;
    vi.spyOn(otpService, 'consumeVerificationToken').mockImplementation(async () => {
      if (consumed) {
        throw new OtpError('Already consumed', 'OTP_TOKEN_INVALID', 400);
      }
      consumed = true;
      return {
        challengeId: '00000000-0000-4000-8000-000000000099',
        phone: null,
        email: 'ananya@example.in',
        userId: 'user-buyer-01',
      };
    });

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send(basePayload),
      request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send(basePayload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);
    expect(ordersMap.size).toBe(1);
    if (rzpCreateSpy) {
      expect(rzpCreateSpy).toHaveBeenCalledTimes(1);
    }
  });

  it('normalizes equivalent Indian & international contact phone formats consistently across COD and Razorpay and rejects invalid phones', async () => {
    const insertedOrders: Array<Record<string, unknown>> = [];
    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {
        insert: vi.fn().mockImplementation(() => ({
          values: vi.fn().mockImplementation((val: Record<string, unknown>) => {
            if ('buyerPhone' in val) {
              insertedOrders.push(val);
            }
            return Object.assign(Promise.resolve(undefined), {
              onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
            });
          }),
        })),
      };
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: null,
      email: 'ananya@example.in',
      userId: 'user-buyer-01',
    });

    const basePayload = {
      buyerName: 'Ananya Sharma',
      buyerEmail: 'ananya@example.in',
      shippingAddress: {
        line1: '14, Hazratganj',
        city: 'Lucknow',
        pincode: '226001',
      },
      lineItems: [{ productId: 'prod-gorakhpur-terracotta-elephant-01', quantity: 1 }],
      checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
      checkoutOtpToken: 'tok-phone-test',
    };

    // Equivalent Indian formats -> +919876543210 on both COD and Razorpay
    for (const phoneInput of ['9876543210', '09876543210', '+91 98765-43210']) {
      insertedOrders.length = 0;
      const codRes = await request(app)
        .post('/api/orders')
        .set('Authorization', 'Bearer demo-buyer')
        .send({ ...basePayload, buyerPhone: phoneInput, paymentMethod: 'cod' });
      expect(codRes.status).toBe(201);
      expect(insertedOrders[0]?.['buyerPhone']).toBe('+919876543210');

      const rzpRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', 'Bearer demo-buyer')
        .send({ ...basePayload, buyerPhone: phoneInput });
      expect(rzpRes.status).toBe(201);
      expect(rzpRes.body.data.buyerPhone).toBe('+919876543210');
    }

    // Legitimate non-Indian international contact number -> accepted and normalized
    insertedOrders.length = 0;
    const intlCod = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerPhone: '+1 (415) 555-2671', paymentMethod: 'cod' });
    expect(intlCod.status).toBe(201);
    expect(insertedOrders[0]?.['buyerPhone']).toBe('+14155552671');

    const intlRzp = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerPhone: '+1 (415) 555-2671' });
    expect(intlRzp.status).toBe(201);
    expect(intlRzp.body.data.buyerPhone).toBe('+14155552671');

    // Invalid phone format -> 400 INVALID_PHONE on both COD and Razorpay
    const invalidCod = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerPhone: 'not-a-phone-number', paymentMethod: 'cod' });
    expect(invalidCod.status).toBe(400);
    expect(invalidCod.body.error.code).toBe('INVALID_PHONE');

    const invalidRzp = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerPhone: 'not-a-phone-number' });
    expect(invalidRzp.status).toBe(400);
    expect(invalidRzp.body.error.code).toBe('INVALID_PHONE');
  });
});
