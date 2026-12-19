import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  formatVersion,
  normalizeVersionInput,
  parseConstraint,
  parseSemver,
  resolveVersion,
} from '../src/version';
import type { Release } from '../src/types';

function release(tag_name: string, overrides: Partial<Release> = {}): Release {
  return {
    tag_name,
    draft: false,
    prerelease: false,
    assets: [],
    ...overrides,
  };
}

describe('normalizeVersionInput', () => {
  it('strips a leading v and normalizes latest', () => {
    expect(normalizeVersionInput('v0.4.2')).toBe('0.4.2');
    expect(normalizeVersionInput('V1.2.3')).toBe('1.2.3');
    expect(normalizeVersionInput('  v0.4  ')).toBe('0.4');
    expect(normalizeVersionInput('latest')).toBe('latest');
    expect(normalizeVersionInput('LATEST')).toBe('latest');
    expect(normalizeVersionInput('')).toBe('');
  });
});

describe('parseConstraint / parseSemver', () => {
  it('parses progressive constraints', () => {
    expect(parseConstraint('').kind).toBe('latest');
    expect(parseConstraint('latest').kind).toBe('latest');
    expect(parseConstraint('v1')).toMatchObject({ kind: 'partial', parts: [1] });
    expect(parseConstraint('0.4')).toMatchObject({ kind: 'partial', parts: [0, 4] });
    expect(parseConstraint('v0.4.2')).toMatchObject({
      kind: 'exact',
      version: { major: 0, minor: 4, patch: 2, prerelease: [] },
    });
    expect(parseConstraint('0.4.0-rc.1')).toMatchObject({
      kind: 'exact',
      version: { major: 0, minor: 4, patch: 0, prerelease: ['rc', '1'] },
    });
  });

  it('rejects unsupported constraints', () => {
    expect(() => parseConstraint('^0.4.0')).toThrow(/Invalid version constraint/);
    expect(() => parseConstraint('1.2.3.4')).toThrow(/Invalid version constraint/);
    expect(() => parseConstraint('v')).toThrow(/Invalid version constraint/);
  });

  it('parses and formats semver with build metadata ignored', () => {
    const parsed = parseSemver('v1.2.3-beta.1+build.5');
    expect(parsed).not.toBeNull();
    expect(formatVersion(parsed!)).toBe('1.2.3-beta.1');
    expect(parseSemver('not-a-version')).toBeNull();
    expect(parseSemver('latest')).toBeNull();
  });

  it('orders semver including prereleases', () => {
    const stable = parseSemver('1.0.0')!;
    const rc = parseSemver('1.0.0-rc.1')!;
    const beta = parseSemver('1.0.0-beta.1')!;
    const rcNumeric = parseSemver('1.0.0-rc.2')!;
    expect(compareVersions(stable, rc)).toBe(1);
    expect(compareVersions(rc, stable)).toBe(-1);
    expect(compareVersions(rc, beta)).toBe(1);
    expect(compareVersions(rcNumeric, rc)).toBe(1);
    expect(compareVersions(parseSemver('0.10.0')!, parseSemver('0.2.0')!)).toBe(1);
  });
});

describe('resolveVersion', () => {
  const releases = [
    release('v0.2.0'),
    release('v0.10.0'),
    release('v1.0.0'),
    release('v1.2.0'),
    release('v1.10.0'),
    release('v1.11.0-rc.1', { prerelease: true }),
    release('v2.0.0', { draft: true }),
    release('v0.4.0'),
    release('v0.4.2'),
    release('v0.4.5', { draft: true }),
    release('v0.5.0'),
    release('v0.3.0', { prerelease: true }),
  ];

  it('resolves latest to the highest stable release, skipping drafts and prereleases', () => {
    const resolved = resolveVersion('latest', releases, 'agore-dev/agore');
    expect(resolved.version).toBe('1.10.0');
    expect(resolved.tag).toBe('v1.10.0');
  });

  it('treats empty input as latest and tolerates a leading v', () => {
    expect(resolveVersion('', releases).version).toBe('1.10.0');
    expect(resolveVersion('vlatest', releases).version).toBe('1.10.0');
  });

  it('resolves a major constraint to the highest matching x.y.z', () => {
    expect(resolveVersion('1', releases).version).toBe('1.10.0');
    expect(resolveVersion('v1', releases).version).toBe('1.10.0');
  });

  it('resolves a major.minor constraint to the highest matching patch', () => {
    expect(resolveVersion('0.4', releases).version).toBe('0.4.2');
    expect(resolveVersion('v0.4', releases).version).toBe('0.4.2');
  });

  it('resolves an exact version from v-prefixed and unprefixed tags', () => {
    expect(resolveVersion('0.4.0', releases).version).toBe('0.4.0');
    expect(resolveVersion('v0.4.2', releases).version).toBe('0.4.2');
    const unprefixed = [release('0.4.2'), release('v0.4.1')];
    expect(resolveVersion('0.4.2', unprefixed).tag).toBe('0.4.2');
  });

  it('skips prereleases for stable constraints but allows an explicitly requested prerelease', () => {
    expect(resolveVersion('1', releases).version).toBe('1.10.0');
    const resolved = resolveVersion('1.11.0-rc.1', releases);
    expect(resolved.version).toBe('1.11.0-rc.1');
    expect(resolved.tag).toBe('v1.11.0-rc.1');
  });

  it('skips releases marked prerelease even when their tag is stable', () => {
    const list = [release('v2.0.0', { prerelease: true }), release('v1.9.0')];
    expect(resolveVersion('latest', list).version).toBe('1.9.0');
    expect(() => resolveVersion('2.0.0', list)).toThrow(/No release/);
  });

  it('ignores non-semver tags and draft releases', () => {
    const list = [release('nightly'), release('v9.9.9', { draft: true }), release('v0.1.0')];
    expect(resolveVersion('latest', list).version).toBe('0.1.0');
  });

  it('fails clearly when no release matches', () => {
    expect(() => resolveVersion('3', releases, 'agore-dev/agore')).toThrow(
      /No release of agore-dev\/agore matches version "3"/,
    );
    expect(() => resolveVersion('latest', [release('v1.0.0', { draft: true })])).toThrow(/No release/);
  });
});
