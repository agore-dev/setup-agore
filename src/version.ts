import type { Release } from './types';

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export type VersionConstraint =
  | { kind: 'latest'; raw: string }
  | { kind: 'partial'; parts: number[]; raw: string }
  | { kind: 'exact'; version: ParsedVersion; raw: string };

export interface ResolvedRelease {
  version: string;
  tag: string;
  release: Release;
}

const SEMVER_RE =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Normalize a user supplied version string to the canonical no-`v` form.
 * Empty input stays empty; `latest` is normalized to lowercase.
 */
export function normalizeVersionInput(input: string): string {
  let value = input.trim();
  if (value === '') return '';
  value = value.replace(/^[vV]/, '');
  if (value.toLowerCase() === 'latest') return 'latest';
  return value;
}

export function parseSemver(input: string): ParsedVersion | null {
  const value = normalizeVersionInput(input);
  if (!value || value === 'latest') return null;
  const match = SEMVER_RE.exec(value);
  if (!match) return null;
  const prerelease = match[4] ? match[4].split('.') : [];
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  };
}

export function formatVersion(version: ParsedVersion): string {
  const base = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length > 0 ? `${base}-${version.prerelease.join('.')}` : base;
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (leftNumeric) {
      return -1;
    } else if (rightNumeric) {
      return 1;
    } else {
      return left < right ? -1 : 1;
    }
  }
  return 0;
}

export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

export function parseConstraint(input: string): VersionConstraint {
  const trimmed = input.trim();
  if (trimmed === '') {
    return { kind: 'latest', raw: 'latest' };
  }
  const normalized = normalizeVersionInput(trimmed);
  if (normalized === '') {
    throw new Error(
      `Invalid version constraint "${input}". Expected "latest", "<major>", "<major>.<minor>", or an exact "<major>.<minor>.<patch>" version.`,
    );
  }
  if (normalized === 'latest') {
    return { kind: 'latest', raw: normalized };
  }
  const exact = parseSemver(normalized);
  if (exact) {
    return { kind: 'exact', version: exact, raw: normalized };
  }
  const majorOnly = /^(\d+)$/.exec(normalized);
  if (majorOnly) {
    return { kind: 'partial', parts: [Number(majorOnly[1])], raw: normalized };
  }
  const majorMinor = /^(\d+)\.(\d+)$/.exec(normalized);
  if (majorMinor) {
    return { kind: 'partial', parts: [Number(majorMinor[1]), Number(majorMinor[2])], raw: normalized };
  }
  throw new Error(
    `Invalid version constraint "${input}". Expected "latest", "<major>", "<major>.<minor>", or an exact "<major>.<minor>.<patch>" version.`,
  );
}

export function validateVersionConstraint(input: string): string {
  const constraint = parseConstraint(input);
  return constraint.raw;
}

function matchesPartial(version: ParsedVersion, parts: number[]): boolean {
  if (parts[0] !== undefined && version.major !== parts[0]) return false;
  if (parts[1] !== undefined && version.minor !== parts[1]) return false;
  return true;
}

/**
 * Resolve a version constraint against a GitHub Releases list.
 *
 * Drafts are always ignored. Prereleases are ignored unless an exact
 * prerelease version was requested. Canonical returned versions never carry a
 * leading `v`.
 */
export function resolveVersion(constraintInput: string, releases: Release[], repoLabel = 'repository'): ResolvedRelease {
  const constraint = parseConstraint(constraintInput);
  const requestedPrerelease = constraint.kind === 'exact' && constraint.version.prerelease.length > 0;

  let best: { version: ParsedVersion; release: Release; tag: string } | undefined;
  for (const release of releases) {
    if (release.draft) continue;
    const version = parseSemver(release.tag_name);
    if (!version) continue;

    const isPrerelease = version.prerelease.length > 0 || release.prerelease;
    if (requestedPrerelease) {
      if (version.prerelease.length === 0) continue;
    } else if (isPrerelease) {
      continue;
    }

    const matches =
      constraint.kind === 'latest'
        ? true
        : constraint.kind === 'partial'
          ? matchesPartial(version, constraint.parts)
          : version.major === constraint.version.major &&
            version.minor === constraint.version.minor &&
            version.patch === constraint.version.patch &&
            version.prerelease.join('.') === constraint.version.prerelease.join('.');
    if (!matches) continue;

    if (!best || compareVersions(version, best.version) > 0) {
      best = { version, release, tag: release.tag_name };
    }
  }

  if (!best) {
    const tags = releases
      .filter((release) => !release.draft)
      .map((release) => release.tag_name)
      .join(', ');
    throw new Error(
      `No release of ${repoLabel} matches version "${constraint.raw}"${tags ? ` (available tags: ${tags})` : ''}.`,
    );
  }

  return {
    version: formatVersion(best.version),
    tag: best.tag,
    release: best.release,
  };
}
