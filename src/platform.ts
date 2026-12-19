import type { ReleaseAsset } from './types';

export type TargetPlatform = 'linux' | 'darwin' | 'windows';
export type TargetArch = 'x64' | 'arm64';
export type ArchiveType = 'tar.gz' | 'zip';

export interface PlatformTarget {
  platform: TargetPlatform;
  arch: TargetArch;
  /** Stable `<platform>-<arch>` identifier used in cache keys and logs. */
  key: string;
}

export function normalizePlatform(value: string): TargetPlatform {
  switch (value.toLowerCase()) {
    case 'linux':
      return 'linux';
    case 'darwin':
    case 'macos':
    case 'mac':
      return 'darwin';
    case 'win32':
    case 'windows':
    case 'win':
      return 'windows';
    default:
      throw new Error(`Unsupported platform "${value}". Supported platforms: linux, darwin, windows.`);
  }
}

export function normalizeArch(value: string): TargetArch {
  switch (value.toLowerCase()) {
    case 'x64':
    case 'amd64':
    case 'x86_64':
      return 'x64';
    case 'arm64':
    case 'aarch64':
      return 'arm64';
    default:
      throw new Error(`Unsupported architecture "${value}". Supported architectures: x64 (amd64/x86_64), arm64 (aarch64).`);
  }
}

export function detectPlatform(
  platformName: string = process.platform,
  archName: string = process.arch,
): PlatformTarget {
  const platform = normalizePlatform(platformName);
  const arch = normalizeArch(archName);
  return { platform, arch, key: `${platform}-${arch}` };
}

export function archiveTypeFor(assetName: string): ArchiveType | null {
  const lower = assetName.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.zip')) return 'zip';
  return null;
}

const OS_PATTERNS: Record<TargetPlatform, RegExp> = {
  linux: /(^|[_.-])linux($|[_.-])/i,
  darwin: /(^|[_.-])(darwin|macos|osx)($|[_.-])/i,
  windows: /(^|[_.-])(windows|win32|win)($|[_.-])/i,
};

const ARCH_PATTERNS: Record<TargetArch, RegExp> = {
  x64: /(^|[_.-])(x86[_-]?64|x64|amd64)($|[_.-])/i,
  arm64: /(^|[_.-])(arm64|aarch64)($|[_.-])/i,
};

function matchesTarget(assetName: string, target: PlatformTarget): boolean {
  return OS_PATTERNS[target.platform].test(assetName) && ARCH_PATTERNS[target.arch].test(assetName);
}

export interface AssetMatchOptions {
  /** Optional binary/project name to prefer when several archives match. */
  preferName?: string;
}

export interface ArchiveMatch {
  asset: ReleaseAsset;
  type: ArchiveType;
}

/**
 * Pick the best release archive for the target platform and architecture.
 *
 * Supports both GoReleaser's default naming (`<name>_<ver>_Linux_x86_64.tar.gz`)
 * and underscore/lowercase naming (`agore-skill_0.4.2_linux_amd64.tar.gz`).
 */
export function findArchiveAsset(
  assets: ReleaseAsset[],
  target: PlatformTarget,
  options: AssetMatchOptions = {},
): ArchiveMatch {
  const preferName = options.preferName?.toLowerCase();
  const candidates: Array<{ asset: ReleaseAsset; type: ArchiveType; score: number }> = [];

  for (const asset of assets) {
    const type = archiveTypeFor(asset.name);
    if (!type) continue;
    if (!matchesTarget(asset.name, target)) continue;

    const preferredType: ArchiveType = target.platform === 'windows' ? 'zip' : 'tar.gz';
    let score = type === preferredType ? 10 : 1;
    const lowerName = asset.name.toLowerCase();
    if (
      preferName &&
      (lowerName.startsWith(`${preferName}_`) ||
        lowerName.startsWith(`${preferName}-`) ||
        lowerName.includes(`_${preferName}_`) ||
        lowerName.includes(`_${preferName}.`))
    ) {
      score += 2;
    }
    candidates.push({ asset, type, score });
  }

  if (candidates.length === 0) {
    const available = assets.map((asset) => asset.name).join(', ') || '(none)';
    throw new Error(
      `No release archive found for ${target.platform}/${target.arch}. Available assets: ${available}`,
    );
  }

  candidates.sort((a, b) => b.score - a.score || a.asset.name.localeCompare(b.asset.name));
  const best = candidates[0];
  if (!best) {
    throw new Error(`No release archive found for ${target.platform}/${target.arch}.`);
  }
  return { asset: best.asset, type: best.type };
}

/**
 * Find the `checksums.txt` asset for a release. Returns undefined when the
 * release does not publish checksums; callers must treat that as fatal.
 */
export function findChecksumAsset(assets: ReleaseAsset[]): ReleaseAsset | undefined {
  const exact = assets.find((asset) => asset.name.toLowerCase() === 'checksums.txt');
  if (exact) return exact;
  const fallback = assets
    .filter((asset) => /(^|[_.-])checksums?\.txt$/i.test(asset.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  return fallback[0];
}
