import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tc from '@actions/tool-cache';
import type { Release, ReleaseClient } from './types';
import type { PlatformTarget } from './platform';
import { findArchiveAsset, findChecksumAsset, type ArchiveType } from './platform';
import { computeSha256, findChecksum, verifySha256 } from './checksum';
import type { PluginDefinition } from './plugins';

function joinForTarget(target: PlatformTarget, ...parts: string[]): string {
  return target.platform === 'windows' ? path.win32.join(...parts) : path.posix.join(...parts);
}

export function resolveDataDir(
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  if (target.platform === 'windows') {
    const localAppData = env.LOCALAPPDATA?.trim();
    if (localAppData) return localAppData;
    const profile = env.USERPROFILE?.trim() || homeDir;
    return path.win32.join(profile, 'AppData', 'Local');
  }
  const xdgDataHome = env.XDG_DATA_HOME?.trim();
  if (xdgDataHome) return xdgDataHome;
  return joinForTarget(target, homeDir, '.local', 'share');
}

export function resolveCacheDir(
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  if (target.platform === 'windows') {
    const localAppData = env.LOCALAPPDATA?.trim();
    const base = localAppData || path.win32.join(env.USERPROFILE?.trim() || homeDir, 'AppData', 'Local');
    return joinForTarget(target, base, 'agore', 'Cache');
  }
  const xdgCacheHome = env.XDG_CACHE_HOME?.trim();
  if (xdgCacheHome) return joinForTarget(target, xdgCacheHome, 'agore');
  return joinForTarget(target, homeDir, '.cache', 'agore');
}

export function pluginsRootDir(
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  return joinForTarget(target, resolveDataDir(target, env, homeDir), 'agore', 'plugins');
}

export function pluginInstallDir(
  definition: Pick<PluginDefinition, 'dirName'>,
  version: string,
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  return joinForTarget(target, pluginsRootDir(target, env, homeDir), definition.dirName, version);
}

export function pluginBinaryName(definition: Pick<PluginDefinition, 'binary'>, target: PlatformTarget): string {
  return target.platform === 'windows' ? `${definition.binary}.exe` : definition.binary;
}

export function pluginBinaryPath(
  definition: Pick<PluginDefinition, 'dirName' | 'binary'>,
  version: string,
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  return joinForTarget(target, pluginInstallDir(definition, version, target, env, homeDir), pluginBinaryName(definition, target));
}

export function agoreBinaryName(target: PlatformTarget): string {
  return target.platform === 'windows' ? 'agore.exe' : 'agore';
}

export function cliCacheDir(
  version: string,
  target: PlatformTarget,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  return joinForTarget(target, resolveCacheDir(target, env, homeDir), 'setup-agore', 'cli', version);
}

export function joinTargetPath(target: PlatformTarget, ...parts: string[]): string {
  return joinForTarget(target, ...parts);
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

export function expandBinaryCandidates(candidates: string[], target: PlatformTarget): string[] {
  if (target.platform !== 'windows') return candidates;
  const expanded: string[] = [];
  for (const candidate of candidates) {
    if (!expanded.includes(candidate)) expanded.push(candidate);
    if (!candidate.toLowerCase().endsWith('.exe')) {
      const exeName = `${candidate}.exe`;
      if (!expanded.includes(exeName)) expanded.push(exeName);
    }
  }
  return expanded;
}

export async function findBinary(rootDir: string, candidates: string[]): Promise<string> {
  const files: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 8) return;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }

  await walk(rootDir, 0);

  const searched = candidates.map((candidate) => path.basename(candidate).toLowerCase());
  for (let index = 0; index < searched.length; index++) {
    const wanted = searched[index];
    if (!wanted) continue;
    const matches = files.filter((file) => path.basename(file).toLowerCase() === wanted);
    if (matches.length > 0) {
      return matches.sort((a, b) => a.localeCompare(b))[0] as string;
    }
  }

  const found = files.map((file) => path.relative(rootDir, file)).join(', ') || '(no files)';
  throw new Error(
    `Could not find binary ${candidates.map((candidate) => `"${candidate}"`).join(' or ')} in the extracted archive. Found: ${found}`,
  );
}

export interface DownloadBinaryOptions {
  client: ReleaseClient;
  release: Release;
  repoLabel: string;
  target: PlatformTarget;
  expectedBinaryNames: string[];
  preferName?: string;
}

export interface DownloadedBinary {
  binaryPath: string;
  tempDir: string;
  assetName: string;
  archiveType: ArchiveType;
}

/**
 * Download checksums.txt and the matching release archive, verify SHA-256
 * before extracting, extract, and locate the expected binary.
 *
 * The caller owns `tempDir` and must remove it when finished.
 */
export async function downloadVerifyExtractBinary(options: DownloadBinaryOptions): Promise<DownloadedBinary> {
  const { client, release, repoLabel, target } = options;
  const archive = findArchiveAsset(release.assets, target, { preferName: options.preferName });
  const checksumAsset = findChecksumAsset(release.assets);
  if (!checksumAsset) {
    throw new Error(
      `Release ${release.tag_name} of ${repoLabel} does not provide checksums.txt; refusing to install without SHA-256 verification.`,
    );
  }

  const checksumContent = (await client.downloadAsset(checksumAsset)).toString('utf8');
  const expected = findChecksum(checksumContent, archive.asset.name);
  const archiveData = await client.downloadAsset(archive.asset);
  const actual = computeSha256(archiveData);
  verifySha256(expected, actual, archive.asset.name);

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-'));
  try {
    const archivePath = path.join(tempDir, path.basename(archive.asset.name));
    await fs.writeFile(archivePath, archiveData);
    const extractDir = path.join(tempDir, 'extract');
    await fs.mkdir(extractDir, { recursive: true });
    if (archive.type === 'zip') {
      await tc.extractZip(archivePath, extractDir);
    } else {
      await tc.extractTar(archivePath, extractDir);
    }
    const binaryPath = await findBinary(extractDir, expandBinaryCandidates(options.expectedBinaryNames, target));
    return { binaryPath, tempDir, assetName: archive.asset.name, archiveType: archive.type };
  } catch (error) {
    await fs.rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}

export interface InstallPluginOptions {
  plugin: PluginDefinition;
  version: string;
  release: Release;
  client: ReleaseClient;
  target: PlatformTarget;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}

/**
 * Install a plugin binary into the managed layout:
 * - Unix: `<XDG_DATA_HOME or ~/.local/share>/agore/plugins/<name>/<version>/agore-<name>`
 * - Windows: `%LOCALAPPDATA%\agore\plugins\<name>\<version>\agore-<name>.exe`
 */
export async function installPluginFromRelease(options: InstallPluginOptions): Promise<string> {
  const { plugin, version, release, client, target } = options;
  const downloaded = await downloadVerifyExtractBinary({
    client,
    release,
    repoLabel: `${plugin.owner}/${plugin.repo}`,
    target,
    expectedBinaryNames: [plugin.binary, plugin.repo],
    preferName: plugin.binary,
  });
  try {
    const destDir = pluginInstallDir(plugin, version, target, options.env, options.homeDir);
    await fs.mkdir(destDir, { recursive: true });
    const destPath = joinForTarget(target, destDir, pluginBinaryName(plugin, target));
    await fs.copyFile(downloaded.binaryPath, destPath);
    if (target.platform !== 'windows') {
      await fs.chmod(destPath, 0o755);
    }
    return destPath;
  } finally {
    await fs.rm(downloaded.tempDir, { recursive: true, force: true });
  }
}
