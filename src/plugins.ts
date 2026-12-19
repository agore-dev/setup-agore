import * as path from 'node:path';
import { loadAgoreConfig, type ConfigPluginEntry } from './config';
import { normalizeVersionInput, validateVersionConstraint } from './version';
import type { PlatformTarget } from './platform';

export interface PluginDefinition {
  /** Canonical key used in outputs, cache keys and agore.yaml: `skill`, `eval`, or `<owner>/<repo>`. */
  key: string;
  /** Short plugin name used for the managed directory layout. */
  name: string;
  owner: string;
  repo: string;
  /** Expected binary basename (without `.exe` on Windows). */
  binary: string;
  /** Directory name under `<data>/agore/plugins/`. */
  dirName: string;
  official: boolean;
}

export interface PluginRequest {
  definition: PluginDefinition;
  constraint: string;
}

export interface ParsedPluginEntry {
  definition: PluginDefinition;
  constraint?: string;
}

export type ParsedPluginInput =
  | { mode: 'default' }
  | { mode: 'none' }
  | { mode: 'explicit'; entries: ParsedPluginEntry[] };

export interface ResolvedPluginRequests {
  requests: PluginRequest[];
  source: 'none' | 'config' | 'input';
  configPath: string;
  configExists: boolean;
  configHadPlugins: boolean;
}

const OFFICIAL_DEFINITIONS: Record<string, PluginDefinition> = {
  skill: {
    key: 'skill',
    name: 'skill',
    owner: 'agore-dev',
    repo: 'agore-skill',
    binary: 'agore-skill',
    dirName: 'skill',
    official: true,
  },
  eval: {
    key: 'eval',
    name: 'eval',
    owner: 'agore-dev',
    repo: 'agore-eval',
    binary: 'agore-eval',
    dirName: 'eval',
    official: true,
  },
};

export const OFFICIAL_PLUGINS: Readonly<Record<string, PluginDefinition>> = Object.freeze(OFFICIAL_DEFINITIONS);

const NAME_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function thirdPartyDefinition(owner: string, repo: string): PluginDefinition {
  const hasAgorePrefix = repo.toLowerCase().startsWith('agore-') && repo.length > 'agore-'.length;
  const name = hasAgorePrefix ? repo.slice('agore-'.length) : repo;
  const binary = hasAgorePrefix ? repo : `agore-${repo}`;
  return {
    key: `${owner}/${repo}`,
    name,
    owner,
    repo,
    binary,
    dirName: name,
    official: false,
  };
}

export function parsePluginName(rawName: string, context = ''): PluginDefinition {
  const name = rawName.trim();
  const suffix = context ? ` ${context}` : '';
  if (!name) {
    throw new Error(`Invalid plugin name${suffix}: name cannot be empty.`);
  }
  const official = OFFICIAL_DEFINITIONS[name];
  if (official) return official;

  const parts = name.split('/');
  if (parts.length === 2) {
    const owner = parts[0] ?? '';
    const repo = parts[1] ?? '';
    if (NAME_SEGMENT_RE.test(owner) && NAME_SEGMENT_RE.test(repo)) {
      return thirdPartyDefinition(owner, repo);
    }
  }
  throw new Error(
    `Invalid plugin "${name}"${suffix}: expected "skill", "eval", or a third-party "<owner>/<repo>" specification.`,
  );
}

function normalizeConstraint(constraint: string, context: string): string {
  const normalized = normalizeVersionInput(constraint);
  if (!normalized) return 'latest';
  try {
    return validateVersionConstraint(normalized);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid plugin version${context}: ${message}`, { cause: error });
  }
}

export function parsePluginToken(token: string, context = ''): ParsedPluginEntry {
  const trimmed = token.trim();
  const suffix = context ? ` ${context}` : '';
  if (!trimmed) {
    throw new Error(`Invalid plugin${suffix}: value cannot be empty.`);
  }
  const at = trimmed.indexOf('@');
  if (at === -1) {
    return { definition: parsePluginName(trimmed, context) };
  }
  if (trimmed.indexOf('@', at + 1) !== -1) {
    throw new Error(`Invalid plugin "${trimmed}"${suffix}: expected at most one "@version" separator.`);
  }
  const name = trimmed.slice(0, at).trim();
  const rawConstraint = trimmed.slice(at + 1).trim();
  const definition = parsePluginName(name, context);
  if (!rawConstraint) {
    return { definition };
  }
  return {
    definition,
    constraint: normalizeConstraint(rawConstraint, ` for plugin "${trimmed}"${suffix}`),
  };
}

function tokenizePluginsInput(input: string): string[] {
  const tokens: string[] = [];
  for (const rawLine of input.split(/\r?\n/)) {
    const withoutComment = rawLine.replace(/#.*$/, '');
    let line = withoutComment.trim();
    if (!line) continue;
    if (line === '-') continue;
    line = line.replace(/^-\s+/, '').trim();
    if (!line) continue;
    for (const part of line.split(',')) {
      const token = part.trim();
      if (token) tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Parse the `plugins` action input.
 *
 * Accepts comma-separated and/or multiline values, optional leading `- ` list
 * markers, `#` comments, and the special value `none`.
 */
export function parsePluginsInput(input: string): ParsedPluginInput {
  if (!input.trim()) {
    return { mode: 'default' };
  }
  const tokens = tokenizePluginsInput(input);
  if (tokens.length === 0) {
    return { mode: 'default' };
  }
  if (tokens.some((token) => token.toLowerCase() === 'none')) {
    if (tokens.length === 1) return { mode: 'none' };
    throw new Error('plugins input cannot combine "none" with other plugins.');
  }

  const deduped = new Map<string, ParsedPluginEntry>();
  for (const token of tokens) {
    const parsed = parsePluginToken(token, 'in plugins input');
    deduped.set(parsed.definition.key, parsed);
  }
  return { mode: 'explicit', entries: [...deduped.values()] };
}

function configEntriesToPins(entries: ConfigPluginEntry[], configPath: string): Map<string, ParsedPluginEntry> {
  const pins = new Map<string, ParsedPluginEntry>();
  for (const entry of entries) {
    const definition = parsePluginName(entry.name, `in ${configPath}`);
    const constraint =
      entry.constraint === undefined || entry.constraint.trim() === ''
        ? undefined
        : normalizeConstraint(entry.constraint, ` for plugin "${entry.name}" in ${configPath}`);
    pins.set(definition.key, constraint ? { definition, constraint } : { definition });
  }
  return pins;
}

/**
 * Resolve requested plugin specs using the `plugins` input and `agore.yaml`
 * fallback / version inheritance.
 */
export async function resolvePluginRequests(options: {
  input: string;
  configPath: string;
  cwd?: string;
}): Promise<ResolvedPluginRequests> {
  const parsedInput = parsePluginsInput(options.input);
  const cwd = options.cwd ?? process.cwd();
  const resolvedConfigPath = path.resolve(cwd, options.configPath);

  if (parsedInput.mode === 'none') {
    return {
      requests: [],
      source: 'none',
      configPath: resolvedConfigPath,
      configExists: false,
      configHadPlugins: false,
    };
  }

  if (parsedInput.mode === 'default') {
    const config = await loadAgoreConfig(resolvedConfigPath);
    const pins = configEntriesToPins(config.plugins, resolvedConfigPath);
    const requests: PluginRequest[] = [...pins.values()].map((pin) => ({
      definition: pin.definition,
      constraint: pin.constraint ?? 'latest',
    }));
    return {
      requests,
      source: 'config',
      configPath: resolvedConfigPath,
      configExists: config.exists,
      configHadPlugins: config.exists && requests.length > 0,
    };
  }

  const needsInheritance = parsedInput.entries.some((entry) => entry.constraint === undefined);
  let pins = new Map<string, ParsedPluginEntry>();
  let config;
  if (needsInheritance) {
    config = await loadAgoreConfig(resolvedConfigPath);
    if (config.exists) {
      pins = configEntriesToPins(config.plugins, resolvedConfigPath);
    }
  }

  const requests: PluginRequest[] = parsedInput.entries.map((entry) => {
    const inherited = pins.get(entry.definition.key)?.constraint;
    return {
      definition: entry.definition,
      constraint: entry.constraint ?? inherited ?? 'latest',
    };
  });

  return {
    requests,
    source: 'input',
    configPath: resolvedConfigPath,
    configExists: config?.exists ?? false,
    configHadPlugins: (config?.plugins.length ?? 0) > 0,
  };
}

export interface PluginWithVersion {
  key: string;
  version: string;
}

/**
 * Deterministic plugin cache key:
 * `setup-agore-v1-<platform>-<arch>-<sorted name@exactVersion pairs>`
 */
export function buildPluginCacheKey(target: PlatformTarget, plugins: PluginWithVersion[]): string {
  const pairs = plugins
    .map((plugin) => `${plugin.key}@${normalizeVersionInput(plugin.version)}`)
    .sort((a, b) => a.localeCompare(b));
  return `setup-agore-v1-${target.platform}-${target.arch}-${pairs.join('_')}`;
}

export function formatPluginVersionsOutput(plugins: PluginWithVersion[]): string {
  const output: Record<string, string> = {};
  for (const plugin of [...plugins].sort((a, b) => a.key.localeCompare(b.key))) {
    output[plugin.key] = normalizeVersionInput(plugin.version);
  }
  return JSON.stringify(output);
}
