import { describe, expect, it } from 'vitest';
import { HttpError, isRetryableError, withRetry } from '../src/github';

describe('withRetry', () => {
  it('retries retryable HTTP failures and eventually succeeds', async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const result = await withRetry(
      async () => {
        attempts++;
        if (attempts < 3) {
          throw new HttpError(503, 'unavailable');
        }
        return 'ok';
      },
      { maxAttempts: 4, baseDelayMs: 10, sleep: async (ms) => void sleeps.push(ms) },
    );
    expect(result).toBe('ok');
    expect(attempts).toBe(3);
    expect(sleeps).toEqual([10, 20]);
  });

  it('does not retry non-retryable failures such as 404', async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new HttpError(404, 'not found');
        },
        { maxAttempts: 4, sleep: async () => undefined },
      ),
    ).rejects.toThrow(/not found/);
    expect(attempts).toBe(1);
  });

  it('retries network errors and respects retry-after delays', async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const result = await withRetry(
      async () => {
        attempts++;
        if (attempts === 1) throw new TypeError('fetch failed');
        if (attempts === 2) throw new HttpError(429, 'rate limited', 1234);
        return 42;
      },
      { maxAttempts: 3, baseDelayMs: 5, sleep: async (ms) => void sleeps.push(ms) },
    );
    expect(result).toBe(42);
    expect(sleeps).toEqual([5, 1234]);
  });

  it('classifies retryable statuses and errors', () => {
    expect(isRetryableError(new HttpError(429, 'rate limit'))).toBe(true);
    expect(isRetryableError(new HttpError(500, 'server error'))).toBe(true);
    expect(isRetryableError(new HttpError(400, 'bad request'))).toBe(false);
    expect(isRetryableError(new TypeError('fetch failed'))).toBe(true);
  });
});
