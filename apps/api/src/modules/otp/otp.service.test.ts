import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { otpChallengesTable, usersTable } from '../../database';
import { UnconfiguredSmsProvider, type SmsOtpSendInput, type SmsProvider } from '../../services/sms';
import {
  OtpError,
  OtpService,
  constantTimeEqualHex,
  generateOtpCode,
  hashOtpCode,
  maskIndianPhone,
  normalizeIndianPhone,
} from './otp.service';

interface MockUserRow {
  id: string;
  phone: string | null;
  phoneVerified: boolean;
}

interface MockChallengeRow {
  id: string;
  purpose: 'buyer_registration' | 'checkout_verification';
  userId: string | null;
  phone: string;
  email: string | null;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  verifiedAt: Date | null;
  verificationTokenHash: string | null;
  consumedAt: Date | null;
  createdAt: Date;
}

/**
 * Minimal Drizzle-compatible in-memory store for deterministic OTP unit tests.
 * Uses query parameter inspection on Drizzle's SQL objects via `toQuery` or simple
 * state tracking per test case.
 */
class InMemoryOtpDb {
  public users = new Map<string, MockUserRow>();
  public challenges = new Map<string, MockChallengeRow>();
  public nowMs = Date.parse('2026-12-10T10:00:00.000Z');
  public executedAdvisoryLocks: Array<[number, number]> = [];
  private txChain: Promise<unknown> = Promise.resolve();

  // Track query predicates cleanly by intercepting Drizzle table references
  public select(fields?: Record<string, unknown>) {
    return {
      from: (table: unknown) => {
        const isUsers = table === usersTable;
        const isChallenges = table === otpChallengesTable;
        let filteredRows: unknown[] = [];

        const chain = {
          where: (condition: unknown) => {
            if (isUsers) {
              const id = extractEqValue(condition, 'id');
              const row = id ? this.users.get(id) : undefined;
              filteredRows = row ? [row] : [];
            } else if (isChallenges) {
              const all = Array.from(this.challenges.values());
              const id = extractEqValue(condition, 'id');
              const phone = extractEqValue(condition, 'phone');
              const userId = extractEqValue(condition, 'user_id');
              const purpose = extractEqValue(condition, 'purpose');
              const gtCreated = extractGtDate(condition, 'created_at');

              filteredRows = all.filter((r) => {
                if (id !== undefined && r.id !== id) return false;
                if (phone !== undefined && r.phone !== phone) return false;
                if (userId !== undefined && r.userId !== userId) return false;
                if (purpose !== undefined && r.purpose !== purpose) return false;
                if (gtCreated !== undefined && !(r.createdAt.getTime() > gtCreated.getTime())) {
                  return false;
                }
                return true;
              });
            }
            return chain;
          },
          orderBy: () => {
            if (isChallenges) {
              filteredRows = [...(filteredRows as MockChallengeRow[])].sort(
                (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
              );
            }
            return chain;
          },
          limit: (n: number) => {
            const sliced = filteredRows.slice(0, n);
            if (!fields) return Promise.resolve(sliced);
            return Promise.resolve(sliced.map((row) => projectFields(row as Record<string, unknown>, fields)));
          },
          then: (resolveFn: (val: unknown[]) => unknown) => {
            if (!fields) return Promise.resolve(filteredRows).then(resolveFn);
            return Promise.resolve(
              filteredRows.map((row) => projectFields(row as Record<string, unknown>, fields)),
            ).then(resolveFn);
          },
        };
        return chain;
      },
    };
  }

  public insert(table: unknown) {
    return {
      values: async (val: Record<string, unknown>) => {
        if (table === otpChallengesTable) {
          const row: MockChallengeRow = {
            id: val['id'] as string,
            purpose: val['purpose'] as MockChallengeRow['purpose'],
            userId: (val['userId'] as string | null) ?? null,
            phone: val['phone'] as string,
            email: (val['email'] as string | null) ?? null,
            codeHash: val['codeHash'] as string,
            attempts: (val['attempts'] as number) ?? 0,
            maxAttempts: (val['maxAttempts'] as number) ?? 5,
            expiresAt: val['expiresAt'] as Date,
            verifiedAt: null,
            verificationTokenHash: null,
            consumedAt: null,
            createdAt: (val['createdAt'] as Date) ?? new Date(this.nowMs),
          };
          this.challenges.set(row.id, row);
        }
        return [];
      },
    };
  }

  public update(table: unknown) {
    return {
      set: (updates: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          const applyUpdate = async (fields?: Record<string, unknown>) => {
            if (table !== otpChallengesTable) return [];
            const id = extractEqValue(condition, 'id');
            const row = id ? this.challenges.get(id) : undefined;
            if (!row) return [];

            // Evaluate atomic conditional predicates
            const purpose = extractEqValue(condition, 'purpose');
            if (purpose !== undefined && row.purpose !== purpose) return [];

            const userId = extractEqValue(condition, 'user_id');
            if (userId !== undefined && row.userId !== userId) return [];

            const tokenHash = extractEqValue(condition, 'verification_token_hash');
            if (tokenHash !== undefined && row.verificationTokenHash !== tokenHash) return [];

            if (hasConditionFlag(condition, 'isNull:verified_at') && row.verifiedAt !== null) {
              return [];
            }
            if (hasConditionFlag(condition, 'isNotNull:verified_at') && row.verifiedAt === null) {
              return [];
            }
            if (hasConditionFlag(condition, 'isNull:consumed_at') && row.consumedAt !== null) {
              return [];
            }
            if (hasConditionFlag(condition, 'lt:attempts') && !(row.attempts < row.maxAttempts)) {
              return [];
            }
            const gtExpires = extractGtDate(condition, 'expires_at');
            if (gtExpires !== undefined && !(row.expiresAt.getTime() > gtExpires.getTime())) {
              return [];
            }

            if (updates['attempts'] !== undefined) {
              row.attempts += 1;
            }
            if (updates['verifiedAt'] instanceof Date) {
              row.verifiedAt = updates['verifiedAt'];
            }
            if (typeof updates['verificationTokenHash'] === 'string') {
              row.verificationTokenHash = updates['verificationTokenHash'];
            }
            if (updates['expiresAt'] instanceof Date) {
              row.expiresAt = updates['expiresAt'];
            }
            if (updates['consumedAt'] instanceof Date) {
              row.consumedAt = updates['consumedAt'];
            }

            const mapped: Record<string, unknown> = {
              id: row.id,
              challengeId: row.id,
              phone: row.phone,
              email: row.email,
              userId: row.userId,
              attempts: row.attempts,
            };
            if (!fields) return [row];
            const out: Record<string, unknown> = {};
            for (const key of Object.keys(fields)) {
              out[key] = mapped[key] ?? (row as unknown as Record<string, unknown>)[key];
            }
            return [out];
          };

          return {
            returning: (fields?: Record<string, unknown>) => applyUpdate(fields),
            then: (resolveFn: (val: unknown[]) => unknown) => applyUpdate().then(resolveFn),
          };
        },
      }),
    };
  }

  public delete(table: unknown) {
    return {
      where: async (condition: unknown) => {
        if (table === otpChallengesTable) {
          const id = extractEqValue(condition, 'id');
          if (id) this.challenges.delete(id);
        }
        return [];
      },
    };
  }

  public async execute(query: unknown): Promise<unknown[]> {
    const chunks = flattenSqlChunks(query);
    const params: number[] = [];
    for (const chunk of chunks) {
      if (typeof chunk === 'number') {
        params.push(chunk);
      } else if (chunk && typeof chunk === 'object' && 'value' in chunk) {
        const val = (chunk as { value?: unknown }).value;
        if (typeof val === 'number') params.push(val);
      }
    }
    if (params.length >= 2) {
      this.executedAdvisoryLocks.push([params[0]!, params[1]!]);
    }
    return [];
  }

  public async transaction<T>(fn: (tx: this) => Promise<T>): Promise<T> {
    const run = this.txChain.then(() => fn(this));
    this.txChain = run.catch(() => undefined);
    return run;
  }
}

function projectFields(row: Record<string, unknown>, fields: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) {
    out[key] = row[key];
  }
  return out;
}

function flattenSqlChunks(node: unknown): unknown[] {
  if (!node || typeof node !== 'object') return [];
  const rec = node as { queryChunks?: unknown[] };
  if (!Array.isArray(rec.queryChunks)) return [];
  const result: unknown[] = [];
  for (const chunk of rec.queryChunks) {
    result.push(chunk);
    result.push(...flattenSqlChunks(chunk));
  }
  return result;
}

function extractEqValue(condition: unknown, columnName: string): string | undefined {
  const chunks = flattenSqlChunks(condition);
  for (let i = 0; i < chunks.length; i++) {
    const col = chunks[i] as { name?: string };
    if (col?.name === columnName) {
      // Look ahead for ` = ` followed by Param or string
      for (let j = i + 1; j < Math.min(i + 5, chunks.length); j++) {
        const c = chunks[j] as { value?: unknown; encoder?: unknown };
        if (c && 'value' in c && c.encoder) {
          if (typeof c.value === 'string') return c.value;
        }
      }
    }
  }
  return undefined;
}

function extractGtDate(condition: unknown, columnName: string): Date | undefined {
  const chunks = flattenSqlChunks(condition);
  for (let i = 0; i < chunks.length; i++) {
    const col = chunks[i] as { name?: string };
    if (col?.name === columnName) {
      for (let j = i + 1; j < Math.min(i + 5, chunks.length); j++) {
        const prev = chunks[j - 1] as { value?: string[] };
        const cur = chunks[j] as { value?: unknown; encoder?: unknown };
        if (
          prev?.value?.some((s) => s.includes('>')) &&
          cur &&
          'value' in cur &&
          cur.value instanceof Date
        ) {
          return cur.value;
        }
      }
    }
  }
  return undefined;
}

function hasConditionFlag(condition: unknown, flag: string): boolean {
  const chunks = flattenSqlChunks(condition);
  const [op, colName] = flag.split(':');
  for (let i = 0; i < chunks.length; i++) {
    const col = chunks[i] as { name?: string };
    if (col?.name === colName) {
      const next = chunks[i + 1] as { value?: string[] } | undefined;
      const text = next?.value?.join('') ?? '';
      if (op === 'isNull' && text.includes('is null')) return true;
      if (op === 'isNotNull' && text.includes('is not null')) return true;
      if (op === 'lt' && text.includes('<')) return true;
    }
  }
  return false;
}

describe('OTP Service Security & Lifecycle', () => {
  let mockDb: InMemoryOtpDb;
  let sentMessages: SmsOtpSendInput[];
  let mockSmsProvider: SmsProvider;
  let service: OtpService;

  beforeEach(() => {
    mockDb = new InMemoryOtpDb();
    sentMessages = [];
    mockSmsProvider = {
      name: 'mock-test-sms',
      sendOtp: vi.fn(async (input: SmsOtpSendInput) => {
        sentMessages.push(input);
        return { delivered: true, provider: 'mock-test-sms', messageId: 'msg-1' };
      }),
    };
    service = new OtpService({
      dbClient: mockDb as unknown as never,
      smsProvider: mockSmsProvider,
      now: () => new Date(mockDb.nowMs),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes valid Indian mobile numbers to +91XXXXXXXXXX and rejects invalid numbers', () => {
    expect(normalizeIndianPhone('9876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('09876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('919876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('+91 98765-43210')).toBe('+919876543210');
    expect(maskIndianPhone('+919876543210')).toBe('+91******3210');

    for (const invalid of ['', '12345', '5123456789', '+19876543210', '+9198765432101', 'abc']) {
      expect(() => normalizeIndianPhone(invalid)).toThrowError(OtpError);
    }
  });

  it('generates 6-digit OTPs, stores only salted HMAC hashes, and compares in constant time', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateOtpCode()));
    for (const code of codes) {
      expect(code).toMatch(/^\d{6}$/);
    }
    expect(codes.size).toBeGreaterThan(1);

    const h1 = hashOtpCode('challenge-1', '123456');
    const h2 = hashOtpCode('challenge-1', '123456');
    const h3 = hashOtpCode('challenge-2', '123456');
    expect(constantTimeEqualHex(h1, h2)).toBe(true);
    expect(constantTimeEqualHex(h1, h3)).toBe(false);
    expect(constantTimeEqualHex(h1, 'short')).toBe(false);
    expect(constantTimeEqualHex(h1, 'z'.repeat(h1.length))).toBe(false);
    expect(constantTimeEqualHex(h1, '')).toBe(false);
    expect(constantTimeEqualHex('aaGG', 'aaGG')).toBe(false);
  });

  it('sends registration OTP, verifies it, and issues a single-use verification token without leaking secrets', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const sendRes = await service.sendOtp({
      purpose: 'buyer_registration',
      phone: '9876543210',
      email: 'Buyer@CraftSure.AI',
    });

    expect(sendRes.phone).toBe('+919876543210');
    expect(sendRes.maskedPhone).toBe('+91******3210');
    expect('code' in sendRes).toBe(false);
    expect('codeHash' in sendRes).toBe(false);
    expect(sentMessages).toHaveLength(1);
    const otpCode = sentMessages[0]!.code;

    const stored = mockDb.challenges.get(sendRes.challengeId)!;
    expect(stored.codeHash).not.toBe(otpCode);
    expect(stored.email).toBe('buyer@craftsure.ai');

    const verifyRes = await service.verifyOtp({
      challengeId: sendRes.challengeId,
      otp: otpCode,
      purpose: 'buyer_registration',
    });
    expect(verifyRes.verified).toBe(true);
    expect(verifyRes.verificationToken).toBeTruthy();

    // Replay verifyOtp fails
    await expect(
      service.verifyOtp({
        challengeId: sendRes.challengeId,
        otp: otpCode,
        purpose: 'buyer_registration',
      }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });

    // Consume verification token succeeds once, then replay fails
    const consumed = await service.consumeVerificationToken({
      challengeId: sendRes.challengeId,
      verificationToken: verifyRes.verificationToken,
      purpose: 'buyer_registration',
    });
    expect(consumed.phone).toBe('+919876543210');

    await expect(
      service.consumeVerificationToken({
        challengeId: sendRes.challengeId,
        verificationToken: verifyRes.verificationToken,
        purpose: 'buyer_registration',
      }),
    ).rejects.toMatchObject({ code: 'OTP_TOKEN_INVALID' });

    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('enforces 5-minute expiry and 5-attempt lockout on invalid OTPs', async () => {
    const sendRes = await service.sendOtp({
      purpose: 'buyer_registration',
      phone: '+919876543210',
    });
    const correctCode = sentMessages[0]!.code;
    const wrongCode = correctCode === '111111' ? '222222' : '111111';

    for (let i = 0; i < 4; i++) {
      await expect(
        service.verifyOtp({
          challengeId: sendRes.challengeId,
          otp: wrongCode,
          purpose: 'buyer_registration',
        }),
      ).rejects.toMatchObject({ code: 'OTP_INVALID', status: 400 });
    }

    // 5th failed attempt locks out the challenge
    await expect(
      service.verifyOtp({
        challengeId: sendRes.challengeId,
        otp: wrongCode,
        purpose: 'buyer_registration',
      }),
    ).rejects.toMatchObject({ code: 'OTP_MAX_ATTEMPTS', status: 429 });

    // Even the correct code is rejected after max attempts
    await expect(
      service.verifyOtp({
        challengeId: sendRes.challengeId,
        otp: correctCode,
        purpose: 'buyer_registration',
      }),
    ).rejects.toMatchObject({ code: 'OTP_MAX_ATTEMPTS', status: 429 });

    // Test expiry on a fresh challenge
    mockDb.nowMs += 2 * 60 * 60 * 1000;
    const fresh = await service.sendOtp({
      purpose: 'buyer_registration',
      phone: '+919876543210',
    });
    const freshCode = sentMessages[1]!.code;
    mockDb.nowMs += 5 * 60 * 1000 + 1;

    await expect(
      service.verifyOtp({
        challengeId: fresh.challengeId,
        otp: freshCode,
        purpose: 'buyer_registration',
      }),
    ).rejects.toMatchObject({ code: 'OTP_EXPIRED', status: 400 });
  });

  it('enforces 60-second resend cooldown and hourly per-phone/per-user rate limits', async () => {
    await service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' });

    // Immediate resend blocked by 60s cooldown
    await expect(
      service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' }),
    ).rejects.toMatchObject({ code: 'OTP_COOLDOWN', status: 429 });

    // Advance 61s each time up to 5 requests in an hour
    for (let i = 0; i < 4; i++) {
      mockDb.nowMs += 61 * 1000;
      await service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' });
    }

    // 6th request within 1 hour blocked by rate limit
    mockDb.nowMs += 61 * 1000;
    await expect(
      service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' }),
    ).rejects.toMatchObject({ code: 'OTP_RATE_LIMITED', status: 429 });
  });

  it('uses verified DB phone only for checkout OTP and rejects wrong user or purpose', async () => {
    mockDb.users.set('buyer-1', {
      id: 'buyer-1',
      phone: '+919876543210',
      phoneVerified: true,
    });
    mockDb.users.set('buyer-unverified', {
      id: 'buyer-unverified',
      phone: '+919811111111',
      phoneVerified: false,
    });

    await expect(
      service.sendOtp({
        purpose: 'checkout_verification',
        userId: 'buyer-unverified',
      }),
    ).rejects.toMatchObject({ code: 'PHONE_NOT_VERIFIED', status: 403 });

    // Even if caller passes a different phone, checkout OTP ignores it and uses users.phone
    const checkoutSend = await service.sendOtp({
      purpose: 'checkout_verification',
      userId: 'buyer-1',
      phone: '+919999999999',
    });
    expect(checkoutSend.phone).toBe('+919876543210');
    const code = sentMessages[0]!.code;

    // Wrong user cannot verify
    await expect(
      service.verifyOtp({
        challengeId: checkoutSend.challengeId,
        otp: code,
        purpose: 'checkout_verification',
        userId: 'other-buyer',
      }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });

    // Wrong purpose cannot verify
    await expect(
      service.verifyOtp({
        challengeId: checkoutSend.challengeId,
        otp: code,
        purpose: 'buyer_registration',
        userId: 'buyer-1',
      }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });

    // Concurrent verification only succeeds once
    const results = await Promise.allSettled([
      service.verifyOtp({
        challengeId: checkoutSend.challengeId,
        otp: code,
        purpose: 'checkout_verification',
        userId: 'buyer-1',
      }),
      service.verifyOtp({
        challengeId: checkoutSend.challengeId,
        otp: code,
        purpose: 'checkout_verification',
        userId: 'buyer-1',
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it('retains failed SMS challenges as expired/consumed and keeps rate-limit history', async () => {
    const unconfiguredService = new OtpService({
      dbClient: mockDb as unknown as never,
      smsProvider: new UnconfiguredSmsProvider(),
      now: () => new Date(mockDb.nowMs),
    });

    await expect(
      unconfiguredService.sendOtp({
        purpose: 'buyer_registration',
        phone: '+919876543210',
      }),
    ).rejects.toMatchObject({ code: 'SMS_PROVIDER_NOT_CONFIGURED', status: 503 });

    expect(mockDb.challenges.size).toBe(1);
    const failedRow = Array.from(mockDb.challenges.values())[0]!;
    expect(failedRow.consumedAt).not.toBeNull();
    expect(failedRow.expiresAt.getTime()).toBeLessThanOrEqual(mockDb.nowMs);

    // Immediate retry after failed delivery is still blocked by 60s cooldown
    await expect(
      unconfiguredService.sendOtp({
        purpose: 'buyer_registration',
        phone: '+919876543210',
      }),
    ).rejects.toMatchObject({ code: 'OTP_COOLDOWN', status: 429 });

    const failingService = new OtpService({
      dbClient: mockDb as unknown as never,
      smsProvider: {
        name: 'failing-gateway',
        sendOtp: async () => {
          throw new Error('Gateway 502');
        },
      },
      now: () => new Date(mockDb.nowMs),
    });

    for (let i = 0; i < 4; i++) {
      mockDb.nowMs += 61 * 1000;
      await expect(
        failingService.sendOtp({
          purpose: 'buyer_registration',
          phone: '+919876543210',
        }),
      ).rejects.toMatchObject({ code: 'SMS_DELIVERY_FAILED', status: 503 });
    }

    // 6th request within 1 hour is blocked by hourly rate limit even though all 5 failed delivery
    mockDb.nowMs += 61 * 1000;
    await expect(
      failingService.sendOtp({
        purpose: 'buyer_registration',
        phone: '+919876543210',
      }),
    ).rejects.toMatchObject({ code: 'OTP_RATE_LIMITED', status: 429 });
  });

  it('serializes concurrent sendOtp calls so cooldown and per-user limits cannot be bypassed', async () => {
    const phoneResults = await Promise.allSettled([
      service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' }),
      service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' }),
      service.sendOtp({ purpose: 'buyer_registration', phone: '+919876543210' }),
    ]);

    expect(phoneResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(phoneResults.filter((r) => r.status === 'rejected')).toHaveLength(2);
    expect(mockDb.executedAdvisoryLocks.length).toBeGreaterThanOrEqual(3);

    // Concurrent checkout requests for the same userId (2 advisory locks each: phone + user)
    mockDb.users.set('buyer-concurrent', {
      id: 'buyer-concurrent',
      phone: '+919822222222',
      phoneVerified: true,
    });

    const userResults = await Promise.allSettled([
      service.sendOtp({ purpose: 'checkout_verification', userId: 'buyer-concurrent' }),
      service.sendOtp({ purpose: 'checkout_verification', userId: 'buyer-concurrent' }),
    ]);

    expect(userResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(userResults.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('expires verification tokens after 10 minutes and prevents concurrent double consumption', async () => {
    mockDb.users.set('buyer-token', {
      id: 'buyer-token',
      phone: '+919833333333',
      phoneVerified: true,
    });

    const send1 = await service.sendOtp({
      purpose: 'checkout_verification',
      userId: 'buyer-token',
    });
    const verified1 = await service.verifyOtp({
      challengeId: send1.challengeId,
      otp: sentMessages[0]!.code,
      purpose: 'checkout_verification',
      userId: 'buyer-token',
    });

    // Advance past 10-minute verification token expiry
    mockDb.nowMs += 10 * 60 * 1000 + 1;
    await expect(
      service.consumeVerificationToken({
        challengeId: verified1.challengeId,
        verificationToken: verified1.verificationToken,
        purpose: 'checkout_verification',
        userId: 'buyer-token',
      }),
    ).rejects.toMatchObject({ code: 'OTP_TOKEN_INVALID', status: 400 });

    // Fresh challenge: concurrent consumeVerificationToken succeeds at most once
    const send2 = await service.sendOtp({
      purpose: 'checkout_verification',
      userId: 'buyer-token',
    });
    const verified2 = await service.verifyOtp({
      challengeId: send2.challengeId,
      otp: sentMessages[1]!.code,
      purpose: 'checkout_verification',
      userId: 'buyer-token',
    });

    const consumeResults = await Promise.allSettled([
      service.consumeVerificationToken({
        challengeId: verified2.challengeId,
        verificationToken: verified2.verificationToken,
        purpose: 'checkout_verification',
        userId: 'buyer-token',
      }),
      service.consumeVerificationToken({
        challengeId: verified2.challengeId,
        verificationToken: verified2.verificationToken,
        purpose: 'checkout_verification',
        userId: 'buyer-token',
      }),
    ]);

    expect(consumeResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(consumeResults.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});
