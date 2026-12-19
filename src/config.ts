import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';

export interface ConfigPluginEntry {
  name: string;
  constraint?: string;
}

export interface ParsedAgoreConfig {
  hasPluginsField: boolean;
  plugins: ConfigPluginEntry[];
}

export interface LoadedAgoreConfig extends ParsedAgoreConfig {
  exists: boolean;
  path: string;
}

function scalarToString(value: unknown, source: string, key: string): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if ('version' in record) {
      const nested = scalarToString(record.version, source, `${key}.version`);
      return nested;
    }
  }
  throw new Error(`${source}: unsupported value for plugins entry "${key}".`);
}

function parsePluginToken(token: string, source: string): ConfigPluginEntry {
  const trimmed = token.trim();
  if (!trimmed) throw new Error(`${source}: empty plugin entry.`);
  const at = trimmed.indexOf('@');
  if (at === -1) return { name: trimmed };
  const name = trimmed.slice(0, at).trim();
  const constraint = trimmed.slice(at + 1).trim();
  if (trimmed.indexOf('@', at + 1) !== -1) {
    throw new Error(`${source}: invalid plugin entry "${trimmed}".`);
  }
  if (!name) throw new Error(`${source}: invalid plugin entry "${trimmed}".`);
  return constraint ? { name, constraint } : { name };
}

function parsePluginsValue(value: unknown, source: string): ConfigPluginEntry[] {
  if (value === null || value === undefined) return [];

  if (typeof value === 'string') {
    const entries: ConfigPluginEntry[] = [];
    for (const part of value.split(/[,\r\n]/)) {
      if (part.trim()) entries.push(parsePluginToken(part, source));
    }
    return entries;
  }

  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (typeof item === 'string') return parsePluginToken(item, source);
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const record = item as Record<string, unknown>;
        if (typeof record.name === 'string') {
          const constraint = scalarToString(record.version, source, `plugins[${index}].version`);
          return constraint ? { name: record.name, constraint } : { name: record.name };
        }
      }
      throw new Error(`${source}: plugins[${index}] must be a "name" or "name@version" string.`);
    });
  }

  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).map(([rawKey, rawValue]) => {
      const name = rawKey.trim();
      if (!name) throw new Error(`${source}: empty plugin name in plugins mapping.`);
      const constraint = scalarToString(rawValue, source, `plugins.${name}`);
      return constraint ? { name, constraint } : { name };
    });
  }

  throw new Error(`${source}: "plugins" must be a mapping or a list.`);
}

/**
 * Parse `agore.yaml` contents. Only the top-level `plugins:` field is
 * interpreted; unknown fields such as `skill:`, `eval:`, `project:` or
 * `workspace:` are ignored.
 */
export function parseAgoreConfig(content: string, source = 'agore.yaml'): ParsedAgoreConfig {
  if (content.trim() === '') {
    return { hasPluginsField: false, plugins: [] };
  }
  let document: unknown;
  try {
    document = load(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/expected a document/i.test(message)) {
      return { hasPluginsField: false, plugins: [] };
    }
    throw new Error(`Failed to parse ${source}: ${message}`, { cause: error });
  }

  if (document === null || document === undefined) {
    return { hasPluginsField: false, plugins: [] };
  }
  if (typeof document !== 'object' || Array.isArray(document)) {
    throw new Error(`${source}: expected a YAML mapping at the top level.`);
  }

  const record = document as Record<string, unknown>;
  if (!('plugins' in record)) {
    return { hasPluginsField: false, plugins: [] };
  }
  return {
    hasPluginsField: true,
    plugins: parsePluginsValue(record.plugins, source),
  };
}

export async function loadAgoreConfig(configPath: string): Promise<LoadedAgoreConfig> {
  let content: string;
  try {
    content = await readFile(configPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return { exists: false, path: configPath, hasPluginsField: false, plugins: [] };
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${configPath}: ${message}`, { cause: error });
  }
  const parsed = parseAgoreConfig(content, configPath);
  return { exists: true, path: configPath, ...parsed };
}
