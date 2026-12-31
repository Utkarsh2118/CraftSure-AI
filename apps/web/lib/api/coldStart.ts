import { ApiClientError } from './client';

export interface ColdStartRetryOptions {
  onSlow?: () => void;
  slowThresholdMs?: number;
  retryDelayMs?: number;
  retries?: number;
}

export function isRetryableColdStartError(err: unknown): boolean {
  if (err instanceof ApiClientError) {
    // Do not retry deterministic 4xx client errors (except 408 Request Timeout)
    if (err.status >= 400 && err.status < 500 && err.status !== 408) {
      return false;
    }
  }
  return true;
}

export async function withColdStartRetry<T>(
  fn: () => Promise<T>,
  options: ColdStartRetryOptions = {},
): Promise<T> {
  const slowThresholdMs = options.slowThresholdMs ?? 4000;
  const retryDelayMs = options.retryDelayMs ?? 500;
  const maxRetries =
    options.retries ??
    (typeof process !== 'undefined' && process.env['NODE_ENV'] === 'test' ? 0 : 1);

  const timer = setTimeout(() => {
    options.onSlow?.();
  }, slowThresholdMs);

  let attempt = 0;
  try {
    while (true) {
      try {
        return await fn();
      } catch (err) {
        if (attempt >= maxRetries || !isRetryableColdStartError(err)) {
          throw err;
        }
        attempt++;
        if (retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
