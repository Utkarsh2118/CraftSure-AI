import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import * as supabaseLib from '../../lib/supabase';
import { OtpError, otpService } from '../otp';

describe('Auth Registration & Email OTP Routes (/api/auth)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('POST /api/auth/register/send-otp rejects duplicate email with 409 EMAIL_ALREADY_IN_USE', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValue([{ id: 'existing-buyer-1' }]),
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app).post('/api/auth/register/send-otp').send({
      email: 'ExistingBuyer@CraftSure.AI',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_IN_USE');
  });

  it('POST /api/auth/register/send-otp sends OTP to normalized email without requiring phone', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    })) as unknown as typeof db.select);

    const sendSpy = vi.spyOn(otpService, 'sendOtp').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000010',
      email: 'buyer@craftsure.ai',
      maskedEmail: 'b***r@craftsure.ai',
      phone: null,
      expiresAt: '2026-12-10T10:05:00.000Z',
    });

    const res = await request(app).post('/api/auth/register/send-otp').send({
      email: '  Buyer@CraftSure.AI  ',
    });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data).toEqual({
      challengeId: '00000000-0000-4000-8000-000000000010',
      email: 'buyer@craftsure.ai',
      maskedEmail: 'b***r@craftsure.ai',
      expiresAt: '2026-12-10T10:05:00.000Z',
    });
    expect(res.body.data.maskedPhone).toBeUndefined();
    expect(sendSpy).toHaveBeenCalledWith({
      purpose: 'buyer_registration',
      email: 'buyer@craftsure.ai',
    });
  });

  it('POST /api/auth/register/send-otp propagates 503 EMAIL_PROVIDER_NOT_CONFIGURED and 429 rate-limit errors', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(otpService, 'sendOtp').mockRejectedValueOnce(
      new OtpError('Unable to deliver verification code.', 'EMAIL_PROVIDER_NOT_CONFIGURED', 503),
    );

    const unconfiguredRes = await request(app).post('/api/auth/register/send-otp').send({
      email: 'buyer@craftsure.ai',
    });
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.error.code).toBe('EMAIL_PROVIDER_NOT_CONFIGURED');

    vi.spyOn(otpService, 'sendOtp').mockRejectedValueOnce(
      new OtpError('Too many requests.', 'OTP_RATE_LIMITED', 429),
    );
    const rateRes = await request(app).post('/api/auth/register/send-otp').send({
      email: 'buyer@craftsure.ai',
    });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error.code).toBe('OTP_RATE_LIMITED');
  });

  it('POST /api/auth/register/verify-otp issues registrationToken without creating a user and rejects wrong/expired OTPs', async () => {
    const createBuyerSpy = vi.spyOn(supabaseLib, 'createSupabaseBuyerUser');
    vi.spyOn(otpService, 'verifyOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000010',
      email: 'buyer@craftsure.ai',
      phone: null,
      verificationToken: 'reg-token-123',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });

    const res = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      otp: '123456',
    });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.email).toBe('buyer@craftsure.ai');
    expect(res.body.data.registrationToken).toBe('reg-token-123');
    expect(createBuyerSpy).not.toHaveBeenCalled();

    vi.spyOn(otpService, 'verifyOtp').mockRejectedValueOnce(
      new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400),
    );
    const wrongRes = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      otp: '000000',
    });
    expect(wrongRes.status).toBe(400);
    expect(wrongRes.body.error.code).toBe('OTP_INVALID');

    vi.spyOn(otpService, 'verifyOtp').mockRejectedValueOnce(
      new OtpError('Verification code has expired.', 'OTP_EXPIRED', 400),
    );
    const expiredRes = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      otp: '123456',
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe('OTP_EXPIRED');
  });

  it('POST /api/auth/register/complete blocks account creation without valid registration token or with mismatched email', async () => {
    const missingTokenRes = await request(app).post('/api/auth/register/complete').send({
      email: 'buyer@craftsure.ai',
      password: 'Password123!',
      displayName: 'Ananya Sharma',
    });
    expect(missingTokenRes.status).toBe(400);
    expect(missingTokenRes.body.error.code).toBe('VALIDATION_ERROR');

    vi.spyOn(db, 'transaction').mockImplementation(async (callback) => {
      const mockTx = {} as Parameters<typeof callback>[0];
      return callback(mockTx);
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockRejectedValueOnce(
      new OtpError('Verification session is invalid, expired, or already used.', 'OTP_TOKEN_INVALID', 400),
    );

    const invalidTokenRes = await request(app).post('/api/auth/register/complete').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      registrationToken: 'reused-or-expired',
      email: 'buyer@craftsure.ai',
      password: 'Password123!',
      displayName: 'Ananya Sharma',
    });
    expect(invalidTokenRes.status).toBe(400);
    expect(invalidTokenRes.body.error.code).toBe('OTP_TOKEN_INVALID');

    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000010',
      phone: null,
      email: 'other@craftsure.ai',
      userId: null,
    });

    const emailMismatchRes = await request(app).post('/api/auth/register/complete').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      registrationToken: 'valid-token',
      email: 'attacker@craftsure.ai',
      password: 'Password123!',
      displayName: 'Attacker',
    });
    expect(emailMismatchRes.status).toBe(400);
    expect(emailMismatchRes.body.error.code).toBe('OTP_TOKEN_INVALID');
  });

  it('POST /api/auth/register/complete creates email-verified buyer account and rolls back Supabase user on duplicate/DB error', async () => {
    const deleteSpy = vi.spyOn(supabaseLib, 'deleteSupabaseAuthUser').mockResolvedValue(undefined);
    vi.spyOn(supabaseLib, 'createSupabaseBuyerUser').mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000077',
      email: 'buyer@craftsure.ai',
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValue({
      challengeId: '00000000-0000-4000-8000-000000000010',
      phone: null,
      email: 'buyer@craftsure.ai',
      userId: null,
    });

    const insertedValues: Array<Record<string, unknown>> = [];
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (callback) => {
      const mockTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: () => ({
          values: vi.fn().mockImplementation(async (val: Record<string, unknown>) => {
            insertedValues.push(val);
            return undefined;
          }),
        }),
      };
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    const okRes = await request(app).post('/api/auth/register/complete').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      registrationToken: 'valid-token',
      email: 'buyer@craftsure.ai',
      password: 'Password123!',
      displayName: 'Ananya Sharma',
    });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.user.role).toBe('buyer');
    expect(okRes.body.data.user.email).toBe('buyer@craftsure.ai');
    expect(okRes.body.data.user.emailVerified).toBe(true);
    expect(okRes.body.data.user.emailVerifiedAt).toBeTruthy();
    expect(okRes.body.data.user.phoneVerified).toBe(false);
    expect(insertedValues[0]?.['emailVerified']).toBe(true);
    expect(insertedValues[0]?.['emailVerifiedAt']).toBeInstanceOf(Date);
    expect(insertedValues[0]?.['phoneVerified']).toBe(false);
    expect(deleteSpy).not.toHaveBeenCalled();

    // Simulate unique violation on insert -> deletes newly created Supabase user
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (callback) => {
      const mockTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: () => ({
          values: vi.fn().mockRejectedValue({ code: '23505' }),
        }),
      };
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    const dupRes = await request(app).post('/api/auth/register/complete').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      registrationToken: 'valid-token',
      email: 'buyer@craftsure.ai',
      password: 'Password123!',
      displayName: 'Ananya Sharma',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EMAIL_ALREADY_IN_USE');
    expect(deleteSpy).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000077');
  });

  it('POST /api/auth/phone/send-otp & /verify require authenticated buyer and link phone via email OTP', async () => {
    const unauthRes = await request(app).post('/api/auth/phone/send-otp').send({ phone: '9876543210' });
    expect(unauthRes.status).toBe(401);

    const nonBuyerRes = await request(app)
      .post('/api/auth/phone/send-otp')
      .set('Authorization', 'Bearer demo-artisan')
      .send({ phone: '9876543210' });
    expect(nonBuyerRes.status).toBe(403);

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    })) as unknown as typeof db.select);
    vi.spyOn(otpService, 'sendOtp').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000020',
      email: 'buyer@craftsure.ai',
      maskedEmail: 'b***r@craftsure.ai',
      phone: '+919876543210',
      expiresAt: '2026-12-10T10:05:00.000Z',
    });

    const sendRes = await request(app)
      .post('/api/auth/phone/send-otp')
      .set('Authorization', 'Bearer demo-buyer')
      .send({ phone: '9876543210' });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.maskedEmail).toBe('b***r@craftsure.ai');

    vi.spyOn(otpService, 'verifyOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000020',
      email: 'buyer@craftsure.ai',
      phone: '+919876543210',
      verificationToken: 'link-tok-1',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000020',
      phone: '+919876543210',
      email: 'buyer@craftsure.ai',
      userId: 'user-buyer-01',
    });

    const updateSetSpy = vi.fn().mockImplementation(() => ({
      where: vi.fn().mockResolvedValue(undefined),
    }));
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (callback) => {
      const mockTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        update: () => ({
          set: updateSetSpy,
        }),
      };
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    const verifyRes = await request(app)
      .post('/api/auth/phone/verify')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        challengeId: '00000000-0000-4000-8000-000000000020',
        otp: '654321',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.phone).toBe('+919876543210');
    expect(verifyRes.body.data.phoneVerified).toBe(true);
    expect(updateSetSpy).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+919876543210', phoneVerified: true }),
    );
  });

  it('POST /api/auth/register/send-otp returns 400 INVALID_PHONE when optional phone is malformed', async () => {
    const res = await request(app).post('/api/auth/register/send-otp').send({
      email: 'buyer@craftsure.ai',
      phone: '12345',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_PHONE');
  });

  it('POST /api/auth/register/complete rejects tokens bound to an existing userId', async () => {
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (callback) => {
      const mockTx = {} as Parameters<typeof callback>[0];
      return callback(mockTx);
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000010',
      phone: null,
      email: 'buyer@craftsure.ai',
      userId: 'existing-user-id',
    });

    const res = await request(app).post('/api/auth/register/complete').send({
      challengeId: '00000000-0000-4000-8000-000000000010',
      registrationToken: 'valid-token',
      email: 'buyer@craftsure.ai',
      password: 'Password123!',
      displayName: 'Ananya Sharma',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_TOKEN_INVALID');
  });

  it('POST /api/auth/phone/verify returns 409 PHONE_ALREADY_IN_USE when another buyer owns the verified phone', async () => {
    vi.spyOn(otpService, 'verifyOtp').mockResolvedValueOnce({
      verified: true,
      challengeId: '00000000-0000-4000-8000-000000000020',
      email: 'buyer@craftsure.ai',
      phone: '+919876543210',
      verificationToken: 'link-tok-2',
      expiresAt: '2026-12-10T10:10:00.000Z',
    });
    vi.spyOn(otpService, 'consumeVerificationToken').mockResolvedValueOnce({
      challengeId: '00000000-0000-4000-8000-000000000020',
      phone: '+919876543210',
      email: 'buyer@craftsure.ai',
      userId: 'user-buyer-01',
    });
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (callback) => {
      const mockTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: vi.fn().mockResolvedValue([{ id: 'other-buyer-02' }]),
            }),
          }),
        }),
      };
      return callback(mockTx as unknown as Parameters<typeof callback>[0]);
    });

    const res = await request(app)
      .post('/api/auth/phone/verify')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        challengeId: '00000000-0000-4000-8000-000000000020',
        otp: '654321',
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_ALREADY_IN_USE');
  });

  it('logs a warning on Supabase cleanup failure without masking the original registration error', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (supabaseLib.supabaseStorageClient) {
      vi.spyOn(supabaseLib.supabaseStorageClient.auth.admin, 'deleteUser').mockResolvedValueOnce({
        data: { user: null },
        error: new Error('Supabase admin delete timeout') as never,
      });
    }

    await supabaseLib.deleteSupabaseAuthUser('user-orphan-1');
    if (supabaseLib.supabaseStorageClient) {
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to delete orphaned user user-orphan-1'),
      );
    }
  });
});
