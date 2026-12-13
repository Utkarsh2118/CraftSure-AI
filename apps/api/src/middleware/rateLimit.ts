import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { ApiResponse } from '@craftsure/shared-types';

export interface RateLimitOptions {
  /** Window duration in milliseconds. */
  readonly windowMs: number;
  /** Maximum number of requests allowed per key within a single window. */
  readonly maxRequests: number;
  /** Strict maximum number of distinct keys retained in memory. */
  readonly maxEntries?: number;
  /** Optional custom error message returned in HTTP 429 responses. */
  readonly message?: string;
  /** Optional injectable clock (ms since epoch) for deterministic tests. */
  readonly now?: () => number;
  /** Optional key resolver; defaults to verified `req.user.id`. */
  readonly keyResolver?: (req: Request) => string | null;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitMiddleware extends RequestHandler {
  /** Clears all in-memory counters (intended for isolated tests). */
  reset(): void;
  /** Returns current number of tracked keys in memory. */
  size(): number;
  /** Removes expired entries and returns how many were pruned. */
  pruneExpired(): number;
}

const DEFAULT_MAX_ENTRIES = 5_000;
const SWEEP_INTERVAL_CALLS = 100;

/**
 * Resolves a rate-limit key strictly from the verified authenticated user ID.
 * Never falls back to IP addresses or spoofable forwarded headers.
 */
export function authenticatedUserKeyResolver(req: Request): string | null {
  const userId = req.user?.id?.trim();
  if (!userId) {
    return null;
  }
  return `user:${userId}`;
}

/**
 * Creates a bounded in-memory fixed-window rate limiter middleware.
 *
 * Fixed-window behavior:
 * - Each key starts a window of `windowMs` on its first request (`resetAt = now + windowMs`).
 * - Subsequent requests within `[now < resetAt]` increment `count`.
 * - Once `count > maxRequests`, requests fail with HTTP 429 and `Retry-After`.
 * - Once `now >= resetAt`, the window resets with `count = 1`.
 *
 * Memory bounds & cleanup:
 * - Stores at most `maxEntries` entries in a Map (default 5,000) without background timers.
 * - Periodically prunes expired entries and prunes before capacity checks.
 * - When full after pruning expired entries, rejects new unrecorded keys with HTTP 429
 *   instead of evicting active counters belonging to existing users.
 *
 * Single-instance note:
 * - State is per-process in memory; restarts reset counters and multi-instance deployments do not share state.
 */
export function createUserRateLimiter(options: RateLimitOptions): RateLimitMiddleware {
  const windowMs = Math.max(1, Math.floor(options.windowMs));
  const maxRequests = Math.max(1, Math.floor(options.maxRequests));
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? DEFAULT_MAX_ENTRIES));
  const message =
    options.message ?? 'Too many requests. Please wait a moment before trying again.';
  const getNow = options.now ?? Date.now;
  const resolveKey = options.keyResolver ?? authenticatedUserKeyResolver;

  const store = new Map<string, RateLimitEntry>();
  let callCount = 0;

  function pruneExpiredAt(now: number): number {
    let pruned = 0;
    for (const [key, entry] of store.entries()) {
      if (now >= entry.resetAt) {
        store.delete(key);
        pruned += 1;
      }
    }
    return pruned;
  }

  function getEarliestResetAt(): number | null {
    let earliest: number | null = null;
    for (const entry of store.values()) {
      if (earliest === null || entry.resetAt < earliest) {
        earliest = entry.resetAt;
      }
    }
    return earliest;
  }

  const middleware: RateLimitMiddleware = Object.assign(
    (req: Request, res: Response, next: NextFunction): void => {
      if (req.method === 'OPTIONS') {
        next();
        return;
      }

      const key = resolveKey(req);
      if (!key) {
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'You must be signed in to access this resource.',
          },
        };
        res.status(401).json(errorBody);
        return;
      }

      const now = getNow();
      callCount += 1;
      if (callCount % SWEEP_INTERVAL_CALLS === 0) {
        pruneExpiredAt(now);
      }

      const existing = store.get(key);
      let entry: RateLimitEntry;

      if (!existing || now >= existing.resetAt) {
        if (!existing && store.size >= maxEntries) {
          pruneExpiredAt(now);
          if (store.size >= maxEntries) {
            const earliestResetAt = getEarliestResetAt() ?? now + windowMs;
            const retryAfterSeconds = Math.max(1, Math.ceil((earliestResetAt - now) / 1000));
            res.setHeader('RateLimit-Limit', String(maxRequests));
            res.setHeader('RateLimit-Remaining', '0');
            res.setHeader('RateLimit-Reset', String(retryAfterSeconds));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            const errorBody: ApiResponse<never> = {
              ok: false,
              error: {
                code: 'RATE_LIMIT_EXCEEDED',
                message,
              },
            };
            res.status(429).json(errorBody);
            return;
          }
        }
        entry = {
          count: 1,
          resetAt: now + windowMs,
        };
        store.set(key, entry);
      } else {
        entry = existing;
        entry.count += 1;
      }

      const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      const remaining = Math.max(0, maxRequests - entry.count);

      res.setHeader('RateLimit-Limit', String(maxRequests));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(resetSeconds));

      if (entry.count > maxRequests) {
        res.setHeader('Retry-After', String(resetSeconds));
        const errorBody: ApiResponse<never> = {
          ok: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message,
          },
        };
        res.status(429).json(errorBody);
        return;
      }

      next();
    },
    {
      reset(): void {
        store.clear();
        callCount = 0;
      },
      size(): number {
        return store.size;
      },
      pruneExpired(): number {
        return pruneExpiredAt(getNow());
      },
    },
  );

  return middleware;
}
