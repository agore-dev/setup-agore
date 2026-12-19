import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { detectPlatform } from '../src/platform';
import type { Release, ReleaseClient } from '../src/types';
import { computeSha256 } from '../src/checksum';
import {
  cliCacheDir,
  downloadVerifyExtractBinary,
  expandBinaryCandidates,
  findBinary,
  installPluginFromRelease,
  pluginBinaryPath,
  pluginInstallDir,
} from '../src/install';
import { OFFICIAL_PLUGINS } from '../src/plugins';

function pluginDefinition(key: 'skill' | 'eval') {
  const definition = OFFICIAL_PLUGINS[key];
  if (!definition) throw new Error(`missing plugin ${key}`);
  return definition;
}

describe('managed layout paths', () => {
  it('uses XDG_DATA_HOME on Unix and falls back to ~/.local/share', () => {
    const linux = detectPlatform('linux', 'x64');
    const skill = pluginDefinition('skill');
    expect(
      pluginBinaryPath(skill, '0.4.2', linux, { XDG_DATA_HOME: '/tmp/xdg-data' }, '/home/runner'),
    ).toBe('/tmp/xdg-data/agore/plugins/skill/0.4.2/agore-skill');
    expect(pluginBinaryPath(skill, '0.4.2', linux, {}, '/home/runner')).toBe(
      '/home/runner/.local/share/agore/plugins/skill/0.4.2/agore-skill',
    );
    expect(
      cliCacheDir('0.2.0', linux, { XDG_CACHE_HOME: '/tmp/xdg-cache' }, '/home/runner'),
    ).toBe('/tmp/xdg-cache/agore/setup-agore/cli/0.2.0');
    expect(cliCacheDir('0.2.0', linux, {}, '/home/runner')).toBe(
      '/home/runner/.cache/agore/setup-agore/cli/0.2.0',
    );
  });

  it('uses LOCALAPPDATA and .exe on Windows', () => {
    const windows = detectPlatform('win32', 'x64');
    const evalPlugin = pluginDefinition('eval');
    expect(
      pluginBinaryPath(evalPlugin, '0.2.1', windows, { LOCALAPPDATA: 'C:\\Users\\runner\\AppData\\Local' }),
    ).toBe('C:\\Users\\runner\\AppData\\Local\\agore\\plugins\\eval\\0.2.1\\agore-eval.exe');
    expect(
      pluginInstallDir(evalPlugin, '0.2.1', windows, { LOCALAPPDATA: 'C:\\Users\\runner\\AppData\\Local' }),
    ).toBe('C:\\Users\\runner\\AppData\\Local\\agore\\plugins\\eval\\0.2.1');
  });
});

describe('expandBinaryCandidates', () => {
  it('adds .exe candidates on Windows only', () => {
    expect(expandBinaryCandidates(['agore', 'agore'], detectPlatform('win32', 'x64'))).toEqual([
      'agore',
      'agore.exe',
    ]);
    expect(expandBinaryCandidates(['agore'], detectPlatform('linux', 'x64'))).toEqual(['agore']);
  });
});

describe('findBinary', () => {
  it('finds the expected binary recursively and prefers candidate order', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-find-'));
    try {
      await fs.mkdir(path.join(dir, 'nested'), { recursive: true });
      await fs.writeFile(path.join(dir, 'nested', 'README.md'), 'docs');
      await fs.writeFile(path.join(dir, 'nested', 'agore-skill'), 'binary');
      const found = await findBinary(dir, ['agore-skill']);
      expect(found).toBe(path.join(dir, 'nested', 'agore-skill'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('throws with the found files when the binary is absent', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-find-'));
    try {
      await fs.writeFile(path.join(dir, 'README.md'), 'docs');
      await expect(findBinary(dir, ['agore-skill'])).rejects.toThrow(/Could not find binary/);
      await expect(findBinary(dir, ['agore-skill'])).rejects.toThrow(/README\.md/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('downloadVerifyExtractBinary checksum enforcement', () => {
  const target = detectPlatform('linux', 'x64');
  const archiveName = 'agore-skill_0.4.2_linux_amd64.tar.gz';

  function releaseWith(assets: Release['assets']): Release {
    return { tag_name: 'v0.4.2', draft: false, prerelease: false, assets };
  }

  function asset(name: string) {
    return { name, browser_download_url: `https://example.test/${name}`, url: `https://api.example.test/${name}` };
  }

  it('fails closed when checksums.txt is missing', async () => {
    const downloaded: string[] = [];
    const client: ReleaseClient = {
      listReleases: async () => [],
      downloadAsset: async (item) => {
        downloaded.push(item.name);
        return Buffer.from('archive');
      },
    };
    await expect(
      downloadVerifyExtractBinary({
        client,
        release: releaseWith([asset(archiveName)]),
        repoLabel: 'agore-dev/agore-skill',
        target,
        expectedBinaryNames: ['agore-skill'],
      }),
    ).rejects.toThrow(/does not provide checksums\.txt/);
    expect(downloaded).toEqual([]);
  });

  it('fails when the archive has no checksum entry and never downloads or extracts it', async () => {
    const downloaded: string[] = [];
    const client: ReleaseClient = {
      listReleases: async () => [],
      downloadAsset: async (item) => {
        downloaded.push(item.name);
        return Buffer.from(`${'a'.repeat(64)}  some-other-asset.tar.gz\n`);
      },
    };
    await expect(
      downloadVerifyExtractBinary({
        client,
        release: releaseWith([asset(archiveName), asset('checksums.txt')]),
        repoLabel: 'agore-dev/agore-skill',
        target,
        expectedBinaryNames: ['agore-skill'],
      }),
    ).rejects.toThrow(/No SHA-256 checksum entry found/);
    expect(downloaded).toEqual(['checksums.txt']);
  });

  it('fails on checksum mismatch before extraction', async () => {
    const client: ReleaseClient = {
      listReleases: async () => [],
      downloadAsset: async (item) => {
        if (item.name === 'checksums.txt') {
          return Buffer.from(`${'0'.repeat(64)}  ${archiveName}\n`);
        }
        return Buffer.from('tampered archive bytes');
      },
    };
    await expect(
      downloadVerifyExtractBinary({
        client,
        release: releaseWith([asset(archiveName), asset('checksums.txt')]),
        repoLabel: 'agore-dev/agore-skill',
        target,
        expectedBinaryNames: ['agore-skill'],
      }),
    ).rejects.toThrow(/SHA-256 mismatch/);
  });

  it.skipIf(process.platform === 'win32')(
    'verifies, extracts and installs a plugin into the managed directory',
    async () => {
      const work = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-archive-'));
      const dataHome = path.join(work, 'data');
      try {
        const staging = path.join(work, 'staging');
        await fs.mkdir(staging, { recursive: true });
        await fs.writeFile(path.join(staging, 'agore-skill'), '#!/bin/sh\necho skill\n', { mode: 0o755 });
        const archivePath = path.join(work, archiveName);
        execFileSync('tar', ['-czf', archivePath, '-C', staging, 'agore-skill']);

        const archiveBytes = await fs.readFile(archivePath);
        const checksum = computeSha256(archiveBytes);
        const checksumText = `${checksum}  ${archiveName}\n`;
        const client: ReleaseClient = {
          listReleases: async () => [],
          downloadAsset: async (item) => {
            if (item.name === 'checksums.txt') return Buffer.from(checksumText);
            if (item.name === archiveName) return archiveBytes;
            throw new Error(`unexpected download ${item.name}`);
          },
        };
        const release: Release = {
          tag_name: 'v0.4.2',
          draft: false,
          prerelease: false,
          assets: [asset(archiveName), asset('checksums.txt')],
        };
        const realTarget = detectPlatform();
        const destination = await installPluginFromRelease({
          plugin: pluginDefinition('skill'),
          version: '0.4.2',
          release,
          client,
          target: realTarget,
          env: { ...process.env, XDG_DATA_HOME: dataHome },
          homeDir: work,
        });
        expect(destination).toBe(
          path.join(dataHome, 'agore', 'plugins', 'skill', '0.4.2', 'agore-skill'),
        );
        const stat = await fs.stat(destination);
        expect(stat.isFile()).toBe(true);
        expect(stat.mode & 0o111).not.toBe(0);
        expect(await fs.readFile(destination, 'utf8')).toContain('echo skill');
      } finally {
        await fs.rm(work, { recursive: true, force: true });
      }
    },
  );
});
