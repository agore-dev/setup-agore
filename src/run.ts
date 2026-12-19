import * as fs from 'node:fs/promises';
import * as core from '@actions/core';
import * as cache from '@actions/cache';
import * as tc from '@actions/tool-cache';
import type { Release, ReleaseClient } from './types';
import { parseConstraint, resolveVersion, type ResolvedRelease } from './version';
import { detectPlatform, type PlatformTarget } from './platform';
import {
  agoreBinaryName,
  cliCacheDir,
  downloadVerifyExtractBinary,
  fileExists,
  installPluginFromRelease,
  joinTargetPath,
  pluginBinaryName,
  pluginInstallDir,
} from './install';
import {
  buildPluginCacheKey,
  formatPluginVersionsOutput,
  resolvePluginRequests,
  type PluginDefinition,
} from './plugins';
import { GitHubReleaseClient } from './github';
import { addProblemMatcher } from './matcher';

export const CORE_REPOSITORY = { owner: 'agore-dev', repo: 'agore' } as const;

export interface ResolvedPlugin extends PluginDefinition {
  version: string;
  release: Release;
}

export function parseBooleanInput(value: string, defaultValue: boolean, inputName: string): boolean {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '') return defaultValue;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  throw new Error(`Input "${inputName}" must be "true" or "false", got "${value}".`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function chmodExecutable(filePath: string, target: PlatformTarget): Promise<void> {
  if (target.platform === 'windows') return;
  await fs.chmod(filePath, 0o755);
}

async function installAgore(options: {
  resolved: ResolvedRelease;
  target: PlatformTarget;
  client: ReleaseClient;
  cacheEnabled: boolean;
}): Promise<string> {
  const { resolved, target, client, cacheEnabled } = options;
  const version = resolved.version;
  const binaryName = agoreBinaryName(target);

  const existing = tc.find('agore', version, target.arch);
  if (existing) {
    core.info(`Using agore ${version} from the runner tool cache at ${existing}`);
    core.addPath(existing);
    return existing;
  }

  const cacheDir = cliCacheDir(version, target);
  const cacheKey = `setup-agore-cli-v1-${target.platform}-${target.arch}-${version}`;
  let toolDir: string | undefined;
  let restoredFromCache = false;

  if (cacheEnabled) {
    try {
      const restored = await cache.restoreCache([cacheDir], cacheKey);
      if (restored) {
        const cachedBinary = joinTargetPath(target, cacheDir, binaryName);
        if (await fileExists(cachedBinary)) {
          toolDir = await tc.cacheFile(cachedBinary, binaryName, 'agore', version, target.arch);
          restoredFromCache = true;
          core.info(`Restored agore ${version} from cache`);
        } else {
          core.warning(`agore cache ${cacheKey} was restored but ${cachedBinary} is missing; downloading instead.`);
        }
      }
    } catch (error) {
      core.warning(`Failed to restore agore cache: ${errorMessage(error)}`);
    }
  }

  if (!toolDir) {
    const downloaded = await downloadVerifyExtractBinary({
      client,
      release: resolved.release,
      repoLabel: `${CORE_REPOSITORY.owner}/${CORE_REPOSITORY.repo}`,
      target,
      expectedBinaryNames: ['agore'],
      preferName: 'agore',
    });
    try {
      toolDir = await tc.cacheFile(downloaded.binaryPath, binaryName, 'agore', version, target.arch);
    } finally {
      await fs.rm(downloaded.tempDir, { recursive: true, force: true });
    }
    core.info(`Installed agore ${version} from ${downloaded.assetName}`);
  }

  const installedBinary = joinTargetPath(target, toolDir, binaryName);
  await chmodExecutable(installedBinary, target);
  core.addPath(toolDir);

  if (!existing && !restoredFromCache && cacheEnabled) {
    try {
      await fs.mkdir(cacheDir, { recursive: true });
      const cachedBinary = joinTargetPath(target, cacheDir, binaryName);
      await fs.copyFile(installedBinary, cachedBinary);
      await chmodExecutable(cachedBinary, target);
      await cache.saveCache([cacheDir], cacheKey);
    } catch (error) {
      core.warning(`Failed to save agore cache: ${errorMessage(error)}`);
    }
  }

  return toolDir;
}

export async function run(): Promise<void> {
  const versionInput = core.getInput('version') || 'latest';
  const pluginsInput = core.getInput('plugins');
  const configInput = core.getInput('config') || 'agore.yaml';
  const token = core.getInput('github-token') || process.env.GITHUB_TOKEN || '';
  const cacheEnabled = parseBooleanInput(core.getInput('cache'), true, 'cache');
  const problemMatcherEnabled = parseBooleanInput(core.getInput('problem-matcher'), true, 'problem-matcher');

  if (problemMatcherEnabled) {
    const matcherPath = addProblemMatcher();
    core.info(`Registered problem matcher ${matcherPath}`);
  }

  const versionConstraint = parseConstraint(versionInput || 'latest').raw;

  const target = detectPlatform();
  core.info(`Target platform: ${target.platform}/${target.arch}`);

  const cwd = process.env.GITHUB_WORKSPACE || process.cwd();
  const pluginResolution = await resolvePluginRequests({
    input: pluginsInput,
    configPath: configInput,
    cwd,
  });

  if (pluginResolution.source === 'none') {
    core.info('plugins input is "none"; installing agore only.');
  } else if (pluginResolution.requests.length === 0) {
    if (pluginResolution.source === 'config' && !pluginResolution.configExists) {
      core.info(`No plugins input and ${pluginResolution.configPath} was not found; installing agore only.`);
    } else {
      core.info(`No plugins requested in ${pluginResolution.configPath}; installing agore only.`);
    }
  }

  const client = new GitHubReleaseClient(token);
  const releasePromises = new Map<string, Promise<Release[]>>();
  const getReleases = (owner: string, repo: string): Promise<Release[]> => {
    const key = `${owner}/${repo}`;
    let promise = releasePromises.get(key);
    if (!promise) {
      promise = client.listReleases(owner, repo);
      releasePromises.set(key, promise);
    }
    return promise;
  };

  const agoreReleasesPromise = getReleases(CORE_REPOSITORY.owner, CORE_REPOSITORY.repo);
  const resolvedPlugins = await Promise.all(
    pluginResolution.requests.map(async (request): Promise<ResolvedPlugin> => {
      const repoLabel = `${request.definition.owner}/${request.definition.repo}`;
      const releases = await getReleases(request.definition.owner, request.definition.repo);
      const resolved = resolveVersion(request.constraint, releases, repoLabel);
      core.info(`Resolved plugin ${request.definition.key} ${request.constraint} -> ${resolved.version}`);
      return { ...request.definition, version: resolved.version, release: resolved.release };
    }),
  );
  const agoreResolved = resolveVersion(versionConstraint, await agoreReleasesPromise, 'agore-dev/agore');
  core.info(`Resolved agore ${versionConstraint} -> ${agoreResolved.version}`);

  await installAgore({ resolved: agoreResolved, target, client, cacheEnabled });

  let pluginCacheHit = false;
  if (resolvedPlugins.length > 0) {
    const installDirs = resolvedPlugins.map((plugin) => pluginInstallDir(plugin, plugin.version, target));
    const cacheKey = buildPluginCacheKey(target, resolvedPlugins);

    if (cacheEnabled) {
      try {
        const restoredKey = await cache.restoreCache(installDirs, cacheKey);
        if (restoredKey) {
          const binariesPresent = await Promise.all(
            resolvedPlugins.map((plugin, index) =>
              fileExists(
                joinTargetPath(
                  target,
                  installDirs[index] as string,
                  pluginBinaryName(plugin, target),
                ),
              ),
            ),
          );
          if (binariesPresent.every(Boolean)) {
            pluginCacheHit = true;
            core.info(`Restored plugin cache ${cacheKey}`);
          } else {
            core.warning(`Plugin cache ${cacheKey} was restored but some binaries are missing; reinstalling plugins.`);
          }
        }
      } catch (error) {
        core.warning(`Failed to restore plugin cache: ${errorMessage(error)}`);
      }
    }

    if (!pluginCacheHit) {
      if (cacheEnabled) {
        core.info(`Plugin cache miss for ${cacheKey}`);
      }
      await Promise.all(
        resolvedPlugins.map(async (plugin) => {
          const destination = await installPluginFromRelease({
            plugin,
            version: plugin.version,
            release: plugin.release,
            client,
            target,
          });
          core.info(`Installed plugin ${plugin.key} ${plugin.version} -> ${destination}`);
        }),
      );
      if (cacheEnabled) {
        try {
          await cache.saveCache(installDirs, cacheKey);
        } catch (error) {
          core.warning(`Failed to save plugin cache: ${errorMessage(error)}`);
        }
      }
    }

    for (const dir of installDirs) {
      core.addPath(dir);
    }
  }

  core.setOutput('version', agoreResolved.version);
  core.setOutput('plugins', formatPluginVersionsOutput(resolvedPlugins));
  core.setOutput('cache-hit', String(pluginCacheHit));
}
