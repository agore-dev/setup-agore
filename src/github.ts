import { getOctokit } from '@actions/github';
import { GitHub } from '@actions/github/lib/utils';
import type { Release, ReleaseAsset, ReleaseClient } from './types';

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.status === 'number') return record.status;
  const response = record.response;
  if (response && typeof response === 'object') {
    const status = (response as Record<string, unknown>).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

function retryAfterMsFromError(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.retryAfterMs === 'number') return record.retryAfterMs;
  const response = record.response;
  if (response && typeof response === 'object') {
    const headers = (response as Record<string, unknown>).headers as
      | Record<string, unknown>
      | { get?: (name: string) => string | null }
      | undefined;
    if (!headers) return undefined;
    let value: unknown;
    if (typeof (headers as { get?: unknown }).get === 'function') {
      value = (headers as { get: (name: string) => string | null }).get('retry-after');
    } else {
      value = (headers as Record<string, unknown>)['retry-after'];
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
      const date = Date.parse(value);
      if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    }
  }
  return undefined;
}

export function isRetryableError(error: unknown): boolean {
  const status = errorStatus(error);
  if (status !== undefined) {
    return status === 408 || status === 429 || (status >= 500 && status <= 599);
  }
  if (error instanceof TypeError) return true;
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code?: unknown }).code ?? '');
    return ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT'].includes(
      code,
    );
  }
  return false;
}

export async function withRetry<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const sleep = options.sleep ?? defaultSleep;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableError(error)) {
        throw error;
      }
      const retryAfter = retryAfterMsFromError(error);
      const delay = retryAfter ?? baseDelayMs * 2 ** (attempt - 1);
      await sleep(delay);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function parseRetryAfterHeader(value: string | null): number | undefined {
  if (!value || !value.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const FALLBACK_STATUSES = new Set([401, 403, 404]);
const MAX_REDIRECTS = 5;

function downloadHttpError(asset: ReleaseAsset, response: Response): HttpError {
  return new HttpError(
    response.status,
    `Failed to download ${asset.name}: HTTP ${response.status} ${response.statusText}`,
    parseRetryAfterHeader(response.headers.get('retry-after')),
  );
}

/**
 * GitHub Releases API client built on `@actions/github` for release metadata
 * and native `fetch` with retries for release asset downloads.
 *
 * Public release assets are downloaded from `browser_download_url` without an
 * `Authorization` header, so they do not consume GitHub REST API rate limits.
 * Private repository assets fall back to the API asset URL with the token and
 * follow redirects without forwarding the `Authorization` header.
 */
export class GitHubReleaseClient implements ReleaseClient {
  private readonly octokit: ReturnType<typeof getOctokit>;
  private readonly token: string;

  constructor(token: string) {
    this.token = token.trim();
    this.octokit = this.token ? getOctokit(this.token) : new GitHub();
  }

  async listReleases(owner: string, repo: string): Promise<Release[]> {
    return withRetry(async () => {
      const releases = await this.octokit.paginate(this.octokit.rest.repos.listReleases, {
        owner,
        repo,
        per_page: 100,
      });
      return releases.map((release) => ({
        tag_name: release.tag_name,
        draft: Boolean(release.draft),
        prerelease: Boolean(release.prerelease),
        assets: (release.assets ?? []).map((asset) => ({
          name: asset.name,
          browser_download_url: asset.browser_download_url,
          url: asset.url,
          size: asset.size,
        })),
      }));
    });
  }

  private async downloadPublicAsset(asset: ReleaseAsset, url: string): Promise<Buffer> {
    return withRetry(async () => {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'setup-agore',
          Accept: 'application/octet-stream',
        },
        redirect: 'follow',
      });
      if (!response.ok) throw downloadHttpError(asset, response);
      return Buffer.from(await response.arrayBuffer());
    });
  }

  private async downloadApiAsset(asset: ReleaseAsset, url: string): Promise<Buffer> {
    return withRetry(async () => {
      let currentUrl = url;
      let response = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'setup-agore',
          Accept: 'application/octet-stream',
          'X-GitHub-Api-Version': '2022-11-28',
          Authorization: `Bearer ${this.token}`,
        },
        redirect: 'manual',
      });

      let redirects = 0;
      while (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw downloadHttpError(asset, response);
        if (++redirects > MAX_REDIRECTS) {
          throw new Error(`Failed to download ${asset.name}: too many redirects.`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        response = await fetch(currentUrl, {
          headers: {
            'User-Agent': 'setup-agore',
            Accept: 'application/octet-stream',
          },
          redirect: 'manual',
        });
      }

      if (!response.ok) throw downloadHttpError(asset, response);
      return Buffer.from(await response.arrayBuffer());
    });
  }

  async downloadAsset(asset: ReleaseAsset): Promise<Buffer> {
    const browserUrl = asset.browser_download_url?.trim();
    let publicError: unknown;
    if (browserUrl) {
      try {
        return await this.downloadPublicAsset(asset, browserUrl);
      } catch (error) {
        publicError = error;
        const status = errorStatus(error);
        if (status === undefined || !FALLBACK_STATUSES.has(status)) throw error;
      }
    }

    if (this.token && asset.url) {
      return this.downloadApiAsset(asset, asset.url);
    }
    if (publicError) throw publicError;
    throw new Error(
      `Failed to download ${asset.name}: release asset has no browser_download_url and no API fallback is available.`,
    );
  }
}
