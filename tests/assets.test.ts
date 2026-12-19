import { describe, expect, it } from 'vitest';
import { detectPlatform, findArchiveAsset, findChecksumAsset, normalizeArch, normalizePlatform } from '../src/platform';
import type { ReleaseAsset } from '../src/types';

function asset(name: string): ReleaseAsset {
  return {
    name,
    browser_download_url: `https://example.test/${name}`,
  };
}

describe('platform detection', () => {
  it('normalizes platforms and architectures', () => {
    expect(detectPlatform('linux', 'x64')).toEqual({ platform: 'linux', arch: 'x64', key: 'linux-x64' });
    expect(detectPlatform('win32', 'amd64')).toEqual({ platform: 'windows', arch: 'x64', key: 'windows-x64' });
    expect(detectPlatform('darwin', 'aarch64')).toEqual({ platform: 'darwin', arch: 'arm64', key: 'darwin-arm64' });
    expect(normalizePlatform('windows')).toBe('windows');
    expect(normalizeArch('x86_64')).toBe('x64');
    expect(normalizeArch('amd64')).toBe('x64');
    expect(normalizeArch('arm64')).toBe('arm64');
  });

  it('rejects unsupported targets', () => {
    expect(() => detectPlatform('freebsd', 'x64')).toThrow(/Unsupported platform/);
    expect(() => detectPlatform('linux', 'riscv64')).toThrow(/Unsupported architecture/);
  });
});

describe('findArchiveAsset', () => {
  const linuxX64 = detectPlatform('linux', 'x64');
  const linuxArm64 = detectPlatform('linux', 'arm64');
  const darwinArm64 = detectPlatform('darwin', 'arm64');
  const windowsX64 = detectPlatform('win32', 'x64');

  it('matches underscore/lowercase naming (linux_amd64.tar.gz)', () => {
    const assets = [
      asset('checksums.txt'),
      asset('agore-skill_0.4.2_linux_amd64.tar.gz'),
      asset('agore-skill_0.4.2_linux_arm64.tar.gz'),
      asset('agore-skill_0.4.2_darwin_arm64.tar.gz'),
    ];
    const match = findArchiveAsset(assets, linuxX64);
    expect(match.asset.name).toBe('agore-skill_0.4.2_linux_amd64.tar.gz');
    expect(match.type).toBe('tar.gz');
  });

  it('matches GoReleaser default naming (Linux_x86_64.tar.gz)', () => {
    const assets = [
      asset('agore-eval_0.2.1_Linux_x86_64.tar.gz'),
      asset('agore-eval_0.2.1_Linux_arm64.tar.gz'),
      asset('agore-eval_0.2.1_Darwin_x86_64.tar.gz'),
      asset('agore-eval_0.2.1_Windows_x86_64.zip'),
      asset('checksums.txt'),
    ];
    expect(findArchiveAsset(assets, linuxX64, { preferName: 'agore-eval' }).asset.name).toBe(
      'agore-eval_0.2.1_Linux_x86_64.tar.gz',
    );
    expect(findArchiveAsset(assets, linuxArm64).asset.name).toBe('agore-eval_0.2.1_Linux_arm64.tar.gz');
  });

  it('matches macOS arm64 archives', () => {
    const assets = [
      asset('agore-skill_0.4.2_Darwin_x86_64.tar.gz'),
      asset('agore-skill_0.4.2_Darwin_arm64.tar.gz'),
      asset('agore-skill_0.4.2_macos_aarch64.tar.gz'),
    ];
    expect(findArchiveAsset(assets, darwinArm64).asset.name).toBe(
      'agore-skill_0.4.2_Darwin_arm64.tar.gz',
    );
  });

  it('matches Windows zip archives and prefers zip on Windows', () => {
    const assets = [
      asset('agore-skill_0.4.2_Windows_x86_64.zip'),
      asset('agore-skill_0.4.2_Windows_x86_64.tar.gz'),
    ];
    const match = findArchiveAsset(assets, windowsX64);
    expect(match.asset.name).toBe('agore-skill_0.4.2_Windows_x86_64.zip');
    expect(match.type).toBe('zip');
  });

  it('prefers tar.gz on Unix when both archive types exist', () => {
    const assets = [asset('agore_linux_arm64.zip'), asset('agore_linux_arm64.tar.gz')];
    const match = findArchiveAsset(assets, linuxArm64);
    expect(match.asset.name).toBe('agore_linux_arm64.tar.gz');
    expect(match.type).toBe('tar.gz');
  });

  it('prefers the named project when several archives match', () => {
    const assets = [
      asset('other_linux_amd64.tar.gz'),
      asset('agore-skill_0.4.2_linux_amd64.tar.gz'),
    ];
    expect(findArchiveAsset(assets, linuxX64, { preferName: 'agore-skill' }).asset.name).toBe(
      'agore-skill_0.4.2_linux_amd64.tar.gz',
    );
  });

  it('ignores signatures, checksums, wrong architectures and fails with available assets', () => {
    const assets = [
      asset('checksums.txt'),
      asset('agore_skill_linux_amd64.tar.gz.sig'),
      asset('agore_skill_linux_amd64.tar.gz.pem'),
      asset('agore_skill_darwin_arm64.tar.gz'),
    ];
    expect(() => findArchiveAsset(assets, linuxX64)).toThrow(/No release archive found for linux\/x64/);
    expect(() => findArchiveAsset(assets, linuxX64)).toThrow(/agore_skill_linux_amd64\.tar\.gz\.sig/);
  });
});

describe('findChecksumAsset', () => {
  it('finds exact checksums.txt first', () => {
    const assets = [asset('other_checksums.txt'), asset('checksums.txt')];
    expect(findChecksumAsset(assets)?.name).toBe('checksums.txt');
  });

  it('falls back to a checksum-named txt asset', () => {
    expect(findChecksumAsset([asset('agore_checksums.txt')])?.name).toBe('agore_checksums.txt');
  });

  it('returns undefined when no checksums asset exists', () => {
    expect(findChecksumAsset([asset('agore_linux_amd64.tar.gz')])).toBeUndefined();
  });
});
