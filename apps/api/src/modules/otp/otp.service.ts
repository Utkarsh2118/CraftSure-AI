import crypto from 'crypto';
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { OtpChallengePurpose } from '@craftsure/shared-types';
import { env } from '../../config/env';
import { db, otpChallengesTable, usersTable } from '../../database';
import { createSmsProviderFromEnv, type SmsProvider } from '../../services/sms';

const INDIAN_MOBILE_E164_REGEX = /^\+91[6-9][0-9]{9}$/;
const SIX_DIGIT_OTP_REGEX = /^\d{6}$/;

export const DEFAULT_OTP_EXPIRY_MS = 5 * 60 * 1000;
export const DEFAULT_VERIFICATION_TOKEN_EXPIRY_MS = 10 * 60 * 1000;
export const DEFAULT_OTP_MAX_ATTEMPTS = 5;
export const DEFAULT_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const DEFAULT_PER_PHONE_WINDOW_MS = 60 * 60 * 1000;
export const DEFAULT_PER_PHONE_MAX_REQUESTS = 5;
export const DEFAULT_PER_USER_WINDOW_MS = 60 * 60 * 1000;
export const DEFAULT_PER_USER_MAX_REQUESTS = 5;

export class OtpError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code = 'OTP_ERROR', status = 400) {
    super(message);
    this.name = 'OtpError';
    this.code = code;
    this.status = status;
  }
}

export interface OtpRateLimitConfig {
  readonly expiryMs: number;
  readonly verificationTokenExpiryMs: number;
  readonly maxAttempts: number;
  readonly resendCooldownMs: number;
  readonly perPhoneWindowMs: number;
  readonly perPhoneMaxRequests: number;
  readonly perUserWindowMs: number;
  readonly perUserMaxRequests: number;
}

export interface SendOtpInput {
  readonly purpose: OtpChallengePurpose;
  readonly phone?: string | undefined;
  readonly userId?: string | undefined;
  readonly email?: string | undefined;
}

export interface SendOtpResult {
  readonly challengeId: string;
  readonly phone: string;
  readonly maskedPhone: string;
  readonly expiresAt: string;
}

export interface VerifyOtpInput {
  readonly challengeId: string;
  readonly otp: string;
  readonly purpose: OtpChallengePurpose;
  readonly userId?: string | undefined;
}

export interface VerifyOtpResult {
  readonly verified: boolean;
  readonly challengeId: string;
  readonly phone: string;
  readonly verificationToken: string;
  readonly expiresAt: string;
}

export interface ConsumeVerificationTokenInput {
  readonly challengeId: string;
  readonly verificationToken: string;
  readonly purpose: OtpChallengePurpose;
  readonly userId?: string | undefined;
}

export interface ConsumedVerificationResult {
  readonly challengeId: string;
  readonly phone: string;
  readonly email: string | null;
  readonly userId: string | null;
}

export function normalizeIndianPhone(rawPhone: string): string {
  if (typeof rawPhone !== 'string') {
    throw new OtpError('Please enter a valid 10-digit Indian mobile number.', 'INVALID_PHONE', 400);
  }

  const stripped = rawPhone.replace(/[\s\-()]/g, '').trim();
  let normalized = stripped;

  if (/^\+91[0-9]{10}$/.test(stripped)) {
    normalized = stripped;
  } else if (/^91[0-9]{10}$/.test(stripped)) {
    normalized = `+${stripped}`;
  } else if (/^0[0-9]{10}$/.test(stripped)) {
    normalized = `+91${stripped.slice(1)}`;
  } else if (/^[0-9]{10}$/.test(stripped)) {
    normalized = `+91${stripped}`;
  } else {
    throw new OtpError('Please enter a valid 10-digit Indian mobile number.', 'INVALID_PHONE', 400);
  }

  if (!INDIAN_MOBILE_E164_REGEX.test(normalized)) {
    throw new OtpError('Please enter a valid 10-digit Indian mobile number.', 'INVALID_PHONE', 400);
  }

  return normalized;
}

export function maskIndianPhone(e164Phone: string): string {
  return `+91******${e164Phone.slice(-4)}`;
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashAdvisoryLockKey(lockKey: string): readonly [number, number] {
  const digest = crypto.createHash('sha256').update(lockKey).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

function getOtpPepper(): string {
  const configured = (process.env['OTP_PEPPER_SECRET'] ?? env.OTP_PEPPER_SECRET).trim();
  if (configured) {
    return configured;
  }
  if (process.env['NODE_ENV'] === 'test') {
    return 'test-otp-pepper-secret-for-unit-tests';
  }
  throw new OtpError('OTP verification service is not configured.', 'OTP_CONFIG_ERROR', 503);
}

export function hashOtpCode(challengeId: string, code: string, pepper = getOtpPepper()): string {
  return crypto.createHmac('sha256', pepper).update(`otp:${challengeId}:${code}`).digest('hex');
}

export function hashVerificationToken(
  challengeId: string,
  token: string,
  pepper = getOtpPepper(),
): string {
  return crypto.createHmac('sha256', pepper).update(`token:${challengeId}:${token}`).digest('hex');
}

export function constantTimeEqualHex(hexA: string, hexB: string): boolean {
  if (
    !hexA ||
    !hexB ||
    hexA.length !== hexB.length ||
    hexA.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(hexA) ||
    !/^[0-9a-f]+$/i.test(hexB)
  ) {
    return false;
  }
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

type DbLike = typeof db;
type DbRunner = Pick<DbLike, 'select' | 'insert' | 'update' | 'delete'>;

export interface OtpServiceOptions {
  readonly dbClient?: DbLike | undefined;
  readonly smsProvider?: SmsProvider | undefined;
  readonly rateLimits?: Partial<OtpRateLimitConfig> | undefined;
  readonly now?: (() => Date) | undefined;
}

export class OtpService {
  private readonly dbClient: DbLike;
  private readonly smsProvider: SmsProvider;
  private readonly rateLimits: OtpRateLimitConfig;
  private readonly now: () => Date;

  constructor(options: OtpServiceOptions = {}) {
    this.dbClient = options.dbClient ?? db;
    this.smsProvider = options.smsProvider ?? createSmsProviderFromEnv();
    this.now = options.now ?? (() => new Date());
    this.rateLimits = {
      expiryMs: options.rateLimits?.expiryMs ?? DEFAULT_OTP_EXPIRY_MS,
      verificationTokenExpiryMs:
        options.rateLimits?.verificationTokenExpiryMs ?? DEFAULT_VERIFICATION_TOKEN_EXPIRY_MS,
      maxAttempts: options.rateLimits?.maxAttempts ?? DEFAULT_OTP_MAX_ATTEMPTS,
      resendCooldownMs: options.rateLimits?.resendCooldownMs ?? DEFAULT_OTP_RESEND_COOLDOWN_MS,
      perPhoneWindowMs: options.rateLimits?.perPhoneWindowMs ?? DEFAULT_PER_PHONE_WINDOW_MS,
      perPhoneMaxRequests:
        options.rateLimits?.perPhoneMaxRequests ?? DEFAULT_PER_PHONE_MAX_REQUESTS,
      perUserWindowMs: options.rateLimits?.perUserWindowMs ?? DEFAULT_PER_USER_WINDOW_MS,
      perUserMaxRequests: options.rateLimits?.perUserMaxRequests ?? DEFAULT_PER_USER_MAX_REQUESTS,
    };
  }

  public async sendOtp(input: SendOtpInput): Promise<SendOtpResult> {
    const pepper = getOtpPepper();
    const currentNow = this.now();
    const nowMs = currentNow.getTime();

    let resolvedPhone: string;
    const resolvedUserId = input.userId?.trim() || null;

    if (input.purpose === 'checkout_verification') {
      if (!resolvedUserId) {
        throw new OtpError(
          'Authenticated buyer account is required for checkout verification.',
          'UNAUTHORIZED',
          401,
        );
      }

      const [user] = await this.dbClient
        .select({
          id: usersTable.id,
          phone: usersTable.phone,
          phoneVerified: usersTable.phoneVerified,
        })
        .from(usersTable)
        .where(eq(usersTable.id, resolvedUserId))
        .limit(1);

      if (!user || !user.phone || !user.phoneVerified) {
        throw new OtpError(
          'A verified phone number is required before checkout.',
          'PHONE_NOT_VERIFIED',
          403,
        );
      }

      resolvedPhone = normalizeIndianPhone(user.phone);
    } else {
      if (!input.phone) {
        throw new OtpError('Please enter a valid 10-digit Indian mobile number.', 'INVALID_PHONE', 400);
      }
      resolvedPhone = normalizeIndianPhone(input.phone);
    }

    const challengeId = crypto.randomUUID();
    const code = generateOtpCode();
    const codeHash = hashOtpCode(challengeId, code, pepper);
    const expiresAt = new Date(nowMs + this.rateLimits.expiryMs);

    const lockKeys = [`otp:phone:${input.purpose}:${resolvedPhone}`];
    if (resolvedUserId) {
      lockKeys.push(`otp:user:${input.purpose}:${resolvedUserId}`);
    }
    lockKeys.sort();

    await this.dbClient.transaction(async (tx) => {
      for (const lockKey of lockKeys) {
        const [keyHigh, keyLow] = hashAdvisoryLockKey(lockKey);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${keyHigh}, ${keyLow})`);
      }

      await this.enforceRateLimits(tx, resolvedPhone, resolvedUserId, input.purpose, nowMs);

      await tx.insert(otpChallengesTable).values({
        id: challengeId,
        purpose: input.purpose,
        userId: resolvedUserId,
        phone: resolvedPhone,
        email: input.email?.trim().toLowerCase() ?? null,
        codeHash,
        attempts: 0,
        maxAttempts: this.rateLimits.maxAttempts,
        expiresAt,
        createdAt: currentNow,
      });
    });

    let deliveryResult;
    try {
      deliveryResult = await this.smsProvider.sendOtp({
        phone: resolvedPhone,
        code,
        purpose: input.purpose,
        expiresInMinutes: Math.max(1, Math.ceil(this.rateLimits.expiryMs / 60000)),
      });
    } catch {
      await this.markChallengeFailedQuietly(challengeId, currentNow);
      throw new OtpError(
        'Unable to deliver verification code. Please try again later.',
        'SMS_DELIVERY_FAILED',
        503,
      );
    }

    if (!deliveryResult.delivered) {
      await this.markChallengeFailedQuietly(challengeId, currentNow);
      const errorCode =
        deliveryResult.errorCode === 'SMS_PROVIDER_NOT_CONFIGURED'
          ? 'SMS_PROVIDER_NOT_CONFIGURED'
          : 'SMS_DELIVERY_FAILED';
      throw new OtpError(
        'Unable to deliver verification code. Please try again later.',
        errorCode,
        503,
      );
    }

    return {
      challengeId,
      phone: resolvedPhone,
      maskedPhone: maskIndianPhone(resolvedPhone),
      expiresAt: expiresAt.toISOString(),
    };
  }

  public async verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    const pepper = getOtpPepper();
    const trimmedOtp = typeof input.otp === 'string' ? input.otp.trim() : '';

    if (!SIX_DIGIT_OTP_REGEX.test(trimmedOtp)) {
      throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
    }

    const currentNow = this.now();
    const nowMs = currentNow.getTime();

    return this.dbClient.transaction(async (tx) => {
      const [challenge] = await tx
        .select()
        .from(otpChallengesTable)
        .where(eq(otpChallengesTable.id, input.challengeId))
        .limit(1);

      if (!challenge || challenge.purpose !== input.purpose) {
        throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
      }

      if (input.purpose === 'checkout_verification') {
        if (!input.userId || challenge.userId !== input.userId) {
          throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
        }
      } else if (input.userId && challenge.userId !== input.userId) {
        throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
      }

      if (challenge.consumedAt !== null || challenge.verifiedAt !== null) {
        throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
      }

      if (challenge.expiresAt.getTime() <= nowMs) {
        throw new OtpError(
          'Verification code has expired. Please request a new code.',
          'OTP_EXPIRED',
          400,
        );
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        throw new OtpError(
          'Maximum verification attempts exceeded. Please request a new code.',
          'OTP_MAX_ATTEMPTS',
          429,
        );
      }

      const candidateHash = hashOtpCode(challenge.id, trimmedOtp, pepper);
      if (!constantTimeEqualHex(candidateHash, challenge.codeHash)) {
        const incremented = await tx
          .update(otpChallengesTable)
          .set({
            attempts: sql`${otpChallengesTable.attempts} + 1`,
          })
          .where(
            and(
              eq(otpChallengesTable.id, challenge.id),
              lt(otpChallengesTable.attempts, challenge.maxAttempts),
              isNull(otpChallengesTable.verifiedAt),
              isNull(otpChallengesTable.consumedAt),
            ),
          )
          .returning({ attempts: otpChallengesTable.attempts });

        const updatedAttempts = incremented[0]?.attempts ?? challenge.maxAttempts;
        if (updatedAttempts >= challenge.maxAttempts) {
          throw new OtpError(
            'Maximum verification attempts exceeded. Please request a new code.',
            'OTP_MAX_ATTEMPTS',
            429,
          );
        }
        throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
      }

      const verificationToken = crypto.randomBytes(32).toString('hex');
      const verificationTokenHash = hashVerificationToken(challenge.id, verificationToken, pepper);
      const tokenExpiresAt = new Date(nowMs + this.rateLimits.verificationTokenExpiryMs);

      const verifiedRows = await tx
        .update(otpChallengesTable)
        .set({
          verifiedAt: currentNow,
          verificationTokenHash,
          expiresAt: tokenExpiresAt,
        })
        .where(
          and(
            eq(otpChallengesTable.id, challenge.id),
            isNull(otpChallengesTable.verifiedAt),
            isNull(otpChallengesTable.consumedAt),
            lt(otpChallengesTable.attempts, challenge.maxAttempts),
            gt(otpChallengesTable.expiresAt, currentNow),
          ),
        )
        .returning({
          id: otpChallengesTable.id,
          phone: otpChallengesTable.phone,
        });

      const verified = verifiedRows[0];
      if (!verified) {
        throw new OtpError('Invalid or expired verification code.', 'OTP_INVALID', 400);
      }

      return {
        verified: true,
        challengeId: verified.id,
        phone: verified.phone,
        verificationToken,
        expiresAt: tokenExpiresAt.toISOString(),
      };
    });
  }

  public async consumeVerificationToken(
    input: ConsumeVerificationTokenInput,
    tx?: DbRunner,
  ): Promise<ConsumedVerificationResult> {
    const pepper = getOtpPepper();
    if (!input.challengeId || !input.verificationToken) {
      throw new OtpError(
        'Verification session is invalid, expired, or already used.',
        'OTP_TOKEN_INVALID',
        400,
      );
    }

    if (input.purpose === 'checkout_verification' && !input.userId) {
      throw new OtpError(
        'Verification session is invalid, expired, or already used.',
        'OTP_TOKEN_INVALID',
        400,
      );
    }

    const currentNow = this.now();
    const tokenHash = hashVerificationToken(input.challengeId, input.verificationToken, pepper);
    const runner = tx ?? this.dbClient;

    const conditions = [
      eq(otpChallengesTable.id, input.challengeId),
      eq(otpChallengesTable.purpose, input.purpose),
      isNotNull(otpChallengesTable.verifiedAt),
      isNull(otpChallengesTable.consumedAt),
      eq(otpChallengesTable.verificationTokenHash, tokenHash),
      gt(otpChallengesTable.expiresAt, currentNow),
    ];

    if (input.userId) {
      conditions.push(eq(otpChallengesTable.userId, input.userId));
    }

    const consumedRows = await runner
      .update(otpChallengesTable)
      .set({ consumedAt: currentNow })
      .where(and(...conditions))
      .returning({
        challengeId: otpChallengesTable.id,
        phone: otpChallengesTable.phone,
        email: otpChallengesTable.email,
        userId: otpChallengesTable.userId,
      });

    const consumed = consumedRows[0];
    if (!consumed) {
      throw new OtpError(
        'Verification session is invalid, expired, or already used.',
        'OTP_TOKEN_INVALID',
        400,
      );
    }

    return consumed;
  }

  private async enforceRateLimits(
    runner: DbRunner,
    phone: string,
    userId: string | null,
    purpose: OtpChallengePurpose,
    nowMs: number,
  ): Promise<void> {
    const phoneWindowStart = new Date(nowMs - this.rateLimits.perPhoneWindowMs);
    const recentPhoneChallenges = await runner
      .select({ createdAt: otpChallengesTable.createdAt })
      .from(otpChallengesTable)
      .where(
        and(
          eq(otpChallengesTable.phone, phone),
          eq(otpChallengesTable.purpose, purpose),
          gt(otpChallengesTable.createdAt, phoneWindowStart),
        ),
      )
      .orderBy(desc(otpChallengesTable.createdAt));

    const latestPhoneChallenge = recentPhoneChallenges[0];
    if (
      latestPhoneChallenge &&
      nowMs - latestPhoneChallenge.createdAt.getTime() < this.rateLimits.resendCooldownMs
    ) {
      throw new OtpError(
        'Please wait before requesting another verification code.',
        'OTP_COOLDOWN',
        429,
      );
    }

    if (recentPhoneChallenges.length >= this.rateLimits.perPhoneMaxRequests) {
      throw new OtpError(
        'Too many verification code requests. Please try again later.',
        'OTP_RATE_LIMITED',
        429,
      );
    }

    if (userId) {
      const userWindowStart = new Date(nowMs - this.rateLimits.perUserWindowMs);
      const recentUserChallenges = await runner
        .select({ createdAt: otpChallengesTable.createdAt })
        .from(otpChallengesTable)
        .where(
          and(
            eq(otpChallengesTable.userId, userId),
            eq(otpChallengesTable.purpose, purpose),
            gt(otpChallengesTable.createdAt, userWindowStart),
          ),
        )
        .orderBy(desc(otpChallengesTable.createdAt));

      const latestUserChallenge = recentUserChallenges[0];
      if (
        latestUserChallenge &&
        nowMs - latestUserChallenge.createdAt.getTime() < this.rateLimits.resendCooldownMs
      ) {
        throw new OtpError(
          'Please wait before requesting another verification code.',
          'OTP_COOLDOWN',
          429,
        );
      }

      if (recentUserChallenges.length >= this.rateLimits.perUserMaxRequests) {
        throw new OtpError(
          'Too many verification code requests. Please try again later.',
          'OTP_RATE_LIMITED',
          429,
        );
      }
    }
  }

  private async markChallengeFailedQuietly(challengeId: string, failedAt: Date): Promise<void> {
    try {
      await this.dbClient
        .update(otpChallengesTable)
        .set({
          expiresAt: failedAt,
          consumedAt: failedAt,
        })
        .where(and(eq(otpChallengesTable.id, challengeId), isNull(otpChallengesTable.consumedAt)));
    } catch {
      // Best-effort failure marking
    }
  }
}

export const otpService = new OtpService();
