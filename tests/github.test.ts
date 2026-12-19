import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubReleaseClient, HttpError, isRetryableError, withRetry } from '../src/github';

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

function requestHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

describe('GitHubReleaseClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('constructs an unauthenticated client when token is empty or whitespace', () => {
    expect(() => new GitHubReleaseClient('')).not.toThrow();
    expect(() => new GitHubReleaseClient('   ')).not.toThrow();
    expect(() => new GitHubReleaseClient('ghp_secret')).not.toThrow();
  });

  it('downloads public browser_download_url assets without an Authorization header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('public-bytes', { status: 200 }));
    const client = new GitHubReleaseClient('ghp_secret');

    const data = await client.downloadAsset({
      name: 'agore-skill_0.4.2_linux_amd64.tar.gz',
      browser_download_url: 'https://github.com/agore-dev/agore-skill/releases/download/v0.4.2/asset.tar.gz',
      url: 'https://api.github.com/repos/agore-dev/agore-skill/releases/assets/42',
    });

    expect(data.toString()).toBe('public-bytes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe('https://github.com/agore-dev/agore-skill/releases/download/v0.4.2/asset.tar.gz');
    const headers = requestHeaders(init);
    expect(headers.has('authorization')).toBe(false);
    expect(init?.redirect).toBe('follow');
  });

  it('falls back to the API asset URL for private releases and strips Authorization on redirect', async () => {
    const browserUrl = 'https://github.com/agore-dev/private/releases/download/v0.1.0/asset.tar.gz';
    const apiUrl = 'https://api.github.com/repos/agore-dev/private/releases/assets/7';
    const signedUrl = 'https://objects.githubusercontent.com/signed-asset?token=abc';

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === browserUrl) {
          return new Response(null, { status: 404, statusText: 'Not Found' });
        }
        if (url === apiUrl) {
          return new Response(null, { status: 302, headers: { location: signedUrl } });
        }
        if (url === signedUrl) {
          expect(requestHeaders(init).has('authorization')).toBe(false);
          return new Response('private-bytes', { status: 200 });
        }
        throw new Error(`unexpected fetch ${url}`);
      });

    const client = new GitHubReleaseClient('ghp_secret');
    const data = await client.downloadAsset({
      name: 'asset.tar.gz',
      browser_download_url: browserUrl,
      url: apiUrl,
    });

    expect(data.toString()).toBe('private-bytes');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [browserRequestUrl, browserInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(browserRequestUrl).toBe(browserUrl);
    expect(requestHeaders(browserInit).has('authorization')).toBe(false);

    const [apiRequestUrl, apiInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(apiRequestUrl).toBe(apiUrl);
    const apiHeaders = requestHeaders(apiInit);
    expect(apiHeaders.get('authorization')).toBe('Bearer ghp_secret');
    expect(apiHeaders.get('accept')).toBe('application/octet-stream');
    expect(apiInit.redirect).toBe('manual');

    const [redirectedUrl, redirectInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(redirectedUrl).toBe(signedUrl);
    expect(requestHeaders(redirectInit).has('authorization')).toBe(false);
    expect(redirectInit.redirect).toBe('manual');
  });

  it('falls back directly to asset.url when browser_download_url is absent', async () => {
    const apiUrl = 'https://api.github.com/repos/agore-dev/private/releases/assets/9';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        expect(String(input)).toBe(apiUrl);
        expect(requestHeaders(init).get('authorization')).toBe('Bearer ghp_secret');
        return new Response('direct-private-bytes', { status: 200 });
      });

    const client = new GitHubReleaseClient('ghp_secret');
    const data = await client.downloadAsset({ name: 'asset.tar.gz', url: apiUrl });
    expect(data.toString()).toBe('direct-private-bytes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not fall back when no token is available', async () => {
    const browserUrl = 'https://github.com/agore-dev/public/releases/download/v0.1.0/asset.tar.gz';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 403, statusText: 'Forbidden' }));

    const client = new GitHubReleaseClient('');
    await expect(
      client.downloadAsset({
        name: 'asset.tar.gz',
        browser_download_url: browserUrl,
        url: 'https://api.github.com/repos/agore-dev/public/releases/assets/1',
      }),
    ).rejects.toThrow(/HTTP 403/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(requestHeaders(init).has('authorization')).toBe(false);
  });
});
