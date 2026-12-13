import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createUserRateLimiter } from './rateLimit';

function buildTestApp(
  limiter: ReturnType<typeof createUserRateLimiter>,
  options?: { injectUserHeader?: boolean },
) {
  const app = express();
  app.use((req, _res, next) => {
    if (options?.injectUserHeader !== false) {
      const userId = req.headers['x-test-user-id'];
      if (typeof userId === 'string' && userId.trim()) {
        req.user = {
          id: userId,
          email: `${userId}@example.com`,
          role: 'buyer',
        };
      }
    }
    next();
  });

  app.options('/protected', limiter, (_req, res) => {
    res.sendStatus(204);
  });

  app.post('/protected', limiter, (_req, res) => {
    res.status(200).json({ ok: true, data: { accepted: true } });
  });

  return app;
}

describe('createUserRateLimiter middleware', () => {
  it('allows requests up to the limit, emits RateLimit-* headers, and returns 429 with Retry-After on excess', async () => {
    let nowMs = 1_000_000;
    const limiter = createUserRateLimiter({
      windowMs: 60_000,
      maxRequests: 3,
      now: () => nowMs,
    });
    const app = buildTestApp(limiter);

    for (let i = 1; i <= 3; i += 1) {
      const res = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
      expect(res.status).toBe(200);
      expect(res.headers['ratelimit-limit']).toBe('3');
      expect(res.headers['ratelimit-remaining']).toBe(String(3 - i));
      expect(res.headers['ratelimit-reset']).toBe('60');
      expect(res.headers['retry-after']).toBeUndefined();
    }

    nowMs += 15_000; // 45s remaining in window
    const blocked = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('45');
    expect(blocked.headers['ratelimit-limit']).toBe('3');
    expect(blocked.headers['ratelimit-remaining']).toBe('0');
    expect(blocked.headers['ratelimit-reset']).toBe('45');
    expect(blocked.body).toEqual({
      ok: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please wait a moment before trying again.',
      },
    });
  });

  it('resets counter cleanly after window expiry using injected clock', async () => {
    let nowMs = 5_000_000;
    const limiter = createUserRateLimiter({
      windowMs: 30_000,
      maxRequests: 1,
      now: () => nowMs,
    });
    const app = buildTestApp(limiter);

    const first = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(first.status).toBe(200);

    const blocked = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('30');

    nowMs += 30_000;
    const afterExpiry = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(afterExpiry.status).toBe(200);
    expect(afterExpiry.headers['ratelimit-remaining']).toBe('0');
  });

  it('tracks different authenticated user IDs independently', async () => {
    const limiter = createUserRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      now: () => 10_000,
    });
    const app = buildTestApp(limiter);

    const userARes1 = await request(app).post('/protected').set('x-test-user-id', 'buyer-a');
    expect(userARes1.status).toBe(200);

    const userARes2 = await request(app).post('/protected').set('x-test-user-id', 'buyer-a');
    expect(userARes2.status).toBe(429);

    const userBRes = await request(app).post('/protected').set('x-test-user-id', 'buyer-b');
    expect(userBRes.status).toBe(200);
  });

  it('bypasses rate limiting for OPTIONS preflight requests', async () => {
    const limiter = createUserRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      now: () => 10_000,
    });
    const app = buildTestApp(limiter);

    const exhausted = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(exhausted.status).toBe(200);
    const blocked = await request(app).post('/protected').set('x-test-user-id', 'buyer-1');
    expect(blocked.status).toBe(429);

    const preflight = await request(app).options('/protected');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['ratelimit-limit']).toBeUndefined();
  });

  it('fails closed with 401 when req.user.id is missing and never falls back to IP or forwarded headers', async () => {
    const limiter = createUserRateLimiter({
      windowMs: 60_000,
      maxRequests: 5,
      now: () => 10_000,
    });
    const app = buildTestApp(limiter, { injectUserHeader: false });

    const res = await request(app)
      .post('/protected')
      .set('X-Forwarded-For', '203.0.113.99')
      .set('Forwarded', 'for=203.0.113.99');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'You must be signed in to access this resource.',
      },
    });
    expect(limiter.size()).toBe(0);
  });

  it('preserves active counters when saturated, rejects new keys with 429 + Retry-After, and allows new keys after expiry', async () => {
    let nowMs = 1_000;
    const limiter = createUserRateLimiter({
      windowMs: 10_000,
      maxRequests: 2,
      maxEntries: 3,
      now: () => nowMs,
    });
    const app = buildTestApp(limiter);

    await request(app).post('/protected').set('x-test-user-id', 'u1'); // resetAt = 11_000
    nowMs += 2_000; // 3_000
    await request(app).post('/protected').set('x-test-user-id', 'u2'); // resetAt = 13_000
    await request(app).post('/protected').set('x-test-user-id', 'u3'); // resetAt = 13_000
    expect(limiter.size()).toBe(3);

    // Store is full with active entries: new user u4 must be rejected with 429 without evicting u1
    nowMs += 1_500; // 4_500 -> earliest resetAt (u1) is 11_000 -> 6.5s -> ceil = 7s
    const u4Blocked = await request(app).post('/protected').set('x-test-user-id', 'u4');
    expect(u4Blocked.status).toBe(429);
    expect(u4Blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(u4Blocked.headers['retry-after']).toBe('7');
    expect(u4Blocked.headers['ratelimit-remaining']).toBe('0');
    expect(limiter.size()).toBe(3);

    // Existing active user u1 retained its count (1), can use its 2nd request, and hits 429 on 3rd
    const u1Second = await request(app).post('/protected').set('x-test-user-id', 'u1');
    expect(u1Second.status).toBe(200);
    expect(u1Second.headers['ratelimit-remaining']).toBe('0');

    const u1Third = await request(app).post('/protected').set('x-test-user-id', 'u1');
    expect(u1Third.status).toBe(429);

    // Once u1 expires at 11_000, pruning frees a slot so u4 can succeed
    nowMs = 11_000;
    const u4Allowed = await request(app).post('/protected').set('x-test-user-id', 'u4');
    expect(u4Allowed.status).toBe(200);
    expect(limiter.size()).toBe(3);
  });

  it('automatically sweeps expired entries every 100 calls without calling pruneExpired()', async () => {
    let nowMs = 1_000;
    const limiter = createUserRateLimiter({
      windowMs: 10_000,
      maxRequests: 100,
      maxEntries: 500,
      now: () => nowMs,
    });
    const app = buildTestApp(limiter);

    for (let i = 0; i < 20; i += 1) {
      const res = await request(app).post('/protected').set('x-test-user-id', `expired-${i}`);
      expect(res.status).toBe(200);
    }
    expect(limiter.size()).toBe(20);

    // Advance past window expiry; next 80 calls reach callCount = 100 and trigger automatic sweep
    nowMs += 10_000;
    for (let i = 0; i < 80; i += 1) {
      const res = await request(app).post('/protected').set('x-test-user-id', 'active-user');
      expect(res.status).toBe(200);
    }

    expect(limiter.size()).toBe(1);
  });
});
