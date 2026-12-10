import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import { OtpError, otpService } from '../otp';
import { razorpayClient } from '../payments/payments.service';
import { ordersMap } from './orders.router';

describe('Checkout OTP & Order/Payment Enforcement (/api/orders, /api/payments)', () => {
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

  it('rejects alternate checkout phone injection and unverified account phone on checkout-otp/send', async () => {
    const altRes = await request(app)
      .post('/api/orders/checkout-otp/send')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ phone: '+919999999999' });
    expect(altRes.status).toBe(400);
    expect(altRes.body.error.code).toBe('ALTERNATE_PHONE_NOT_ALLOWED');

    vi.spyOn(otpService, 'sendOtp').mockRejectedValueOnce(
      new OtpError('A verified phone number is required before checkout.', 'PHONE_NOT_VERIFIED', 403),
    );
    const unverifiedRes = await request(app)
      .post('/api/orders/checkout-otp/send')
      .set('Authorization', 'Bearer demo-buyer')
      .send({});
    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.body.error.code).toBe('PHONE_NOT_VERIFIED');
  });

  it('issues checkoutOtpToken on valid checkout OTP verification and rejects wrong user/purpose', async () => {
    vi.spyOn(otpService, 'verifyOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000055',
      phone: '+919876543210',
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

  it('blocks POST /api/orders and POST /api/payments/create-order when checkout OTP token is missing, invalid/expired/reused, or phone mismatches', async () => {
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

    // 2. Expired / invalid / reused token -> must NOT create order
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

    // 3. Alternate checkout phone injection -> 403 PHONE_MISMATCH
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: '+919876543210',
      email: null,
      userId: 'user-buyer-01',
    });

    const altPhoneOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        buyerPhone: '9999999999',
        paymentMethod: 'cod',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'valid-token',
      });
    expect(altPhoneOrderRes.status).toBe(403);
    expect(altPhoneOrderRes.body.error.code).toBe('PHONE_MISMATCH');
    expect(ordersMap.size).toBe(0);

    const altPhonePayRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        ...basePayload,
        buyerPhone: '9999999999',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'valid-token',
      });
    expect(altPhonePayRes.status).toBe(403);
    expect(altPhonePayRes.body.error.code).toBe('PHONE_MISMATCH');
    expect(ordersMap.size).toBe(0);
  });

  it('never invokes razorpayClient.orders.create on invalid, expired, reused, or phone-mismatched OTP and allows at most one concurrent request', async () => {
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

    // Phone mismatch -> Razorpay never called
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000099',
      phone: '+919876543210',
      email: null,
      userId: 'user-buyer-01',
    });
    const mismatchRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ ...basePayload, buyerPhone: '9999999999' });
    expect(mismatchRes.status).toBe(403);
    expect(mismatchRes.body.error.code).toBe('PHONE_MISMATCH');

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
        phone: '+919876543210',
        email: null,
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
});
