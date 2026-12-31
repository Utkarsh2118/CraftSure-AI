import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { withColdStartRetry } from './coldStart';
import { ApiClientError } from './client';

describe('withColdStartRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('invokes onSlow after 4000ms while waiting', async () => {
    const onSlow = vi.fn();
    let resolveFn!: (v: string) => void;
    const promise = withColdStartRetry(
      () => new Promise<string>((r) => { resolveFn = r; }),
      { onSlow, slowThresholdMs: 4000, retries: 1 },
    );

    expect(onSlow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4000);
    expect(onSlow).toHaveBeenCalledTimes(1);

    resolveFn('ok');
    await expect(promise).resolves.toBe('ok');
  });

  it('performs one bounded retry on transient error and resolves if retry succeeds', async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce('recovered');

    const promise = withColdStartRetry(fn, { retryDelayMs: 100, retries: 1 });
    await vi.advanceTimersByTimeAsync(100);
    await expect(promise).resolves.toBe('recovered');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does not retry 4xx ApiClientError responses', async () => {
    const err = new ApiClientError(404, 'Product not found', 'NOT_FOUND');
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(err);

    await expect(withColdStartRetry(fn, { retryDelayMs: 100, retries: 1 })).rejects.toThrow(
      'Product not found',
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
