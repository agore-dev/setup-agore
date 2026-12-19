import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadAgoreConfig, parseAgoreConfig } from '../src/config';
import {
  buildPluginCacheKey,
  formatPluginVersionsOutput,
  parsePluginToken,
  parsePluginsInput,
  resolvePluginRequests,
} from '../src/plugins';
import { detectPlatform } from '../src/platform';

function explicitEntries(input: string) {
  const parsed = parsePluginsInput(input);
  expect(parsed.mode).toBe('explicit');
  if (parsed.mode !== 'explicit') throw new Error('expected explicit');
  return parsed.entries;
}

function keys(input: string): string[] {
  return explicitEntries(input).map((entry) => entry.definition.key);
}

describe('parsePluginsInput', () => {
  it('parses comma-separated plugins', () => {
    const entries = explicitEntries('skill, eval');
    expect(entries.map((entry) => entry.definition.key)).toEqual(['skill', 'eval']);
    expect(entries[0]?.constraint).toBeUndefined();
    expect(entries[0]?.definition.owner).toBe('agore-dev');
    expect(entries[0]?.definition.repo).toBe('agore-skill');
    expect(entries[0]?.definition.binary).toBe('agore-skill');
  });

  it('parses multiline plugins with version constraints', () => {
    const entries = explicitEntries('skill\neval@0.2\nskill@v0.4.2');
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.definition.key === 'eval')?.constraint).toBe('0.2');
    // Duplicates keep one entry; the later constraint wins.
    expect(entries.find((entry) => entry.definition.key === 'skill')?.constraint).toBe('0.4.2');
  });

  it('strips leading "- " list markers and "#" comments', () => {
    const input = `
      # plugins for CI
      - skill # lint skills
      - eval@0.2   # evaluate
      skill, eval@latest # trailing comment
    `;
    const entries = explicitEntries(input);
    expect(entries.map((entry) => entry.definition.key).sort()).toEqual(['eval', 'skill']);
    expect(entries.find((entry) => entry.definition.key === 'eval')?.constraint).toBe('latest');
  });

  it('deduplicates repeated plugins', () => {
    expect(keys('skill, skill, eval, skill')).toEqual(['skill', 'eval']);
    const entries = explicitEntries('skill@1, skill@0.4');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.constraint).toBe('0.4');
  });

  it('supports the special value none (case-insensitive)', () => {
    expect(parsePluginsInput('none')).toEqual({ mode: 'none' });
    expect(parsePluginsInput('  NONE # skip plugins\n')).toEqual({ mode: 'none' });
  });

  it('rejects combining none with other plugins', () => {
    expect(() => parsePluginsInput('none, skill')).toThrow(/cannot combine "none"/);
  });

  it('treats empty or comment-only input as default (agore.yaml fallback)', () => {
    expect(parsePluginsInput('')).toEqual({ mode: 'default' });
    expect(parsePluginsInput('   \n')).toEqual({ mode: 'default' });
    expect(parsePluginsInput('# only a comment\n- # empty item')).toEqual({ mode: 'default' });
  });

  it('supports third-party <owner>/<repo> specs', () => {
    const [entry] = explicitEntries('acme/agore-foo@1');
    expect(entry?.definition).toMatchObject({
      key: 'acme/agore-foo',
      name: 'foo',
      owner: 'acme',
      repo: 'agore-foo',
      binary: 'agore-foo',
      dirName: 'foo',
      official: false,
    });
    expect(entry?.constraint).toBe('1');

    const [plain] = explicitEntries('acme/tool');
    expect(plain?.definition).toMatchObject({
      key: 'acme/tool',
      name: 'tool',
      binary: 'agore-tool',
      dirName: 'tool',
    });
  });

  it('rejects malformed plugin specs and version constraints', () => {
    expect(() => parsePluginToken('')).toThrow(/cannot be empty/);
    expect(() => parsePluginToken('owner/repo/extra')).toThrow(/Invalid plugin/);
    expect(() => parsePluginToken('../evil')).toThrow(/Invalid plugin/);
    expect(() => parsePluginToken('skill@bad')).toThrow(/Invalid plugin version/);
    expect(() => parsePluginToken('skill@1@2')).toThrow(/at most one/);
    expect(() => parsePluginToken('/repo')).toThrow(/Invalid plugin/);
  });
});

describe('agore.yaml parser', () => {
  it('reads plugins mapping and ignores unknown fields such as skill and eval', () => {
    const parsed = parseAgoreConfig(
      `
version: 1
project:
  name: demo
skill:
  lint:
    strict: true
eval:
  model: mock
plugins:
  skill: "0.4"
  eval: 0.2
  acme/agore-foo: v1.2.3
`,
      'agore.yaml',
    );
    expect(parsed.hasPluginsField).toBe(true);
    expect(parsed.plugins).toEqual([
      { name: 'skill', constraint: '0.4' },
      { name: 'eval', constraint: '0.2' },
      { name: 'acme/agore-foo', constraint: 'v1.2.3' },
    ]);
  });

  it('reads plugins as a list of name@version strings', () => {
    const parsed = parseAgoreConfig(`
plugins:
  - skill@0.4
  - eval
`);
    expect(parsed.plugins).toEqual([{ name: 'skill', constraint: '0.4' }, { name: 'eval' }]);
  });

  it('handles absent or empty plugins without failing', () => {
    expect(parseAgoreConfig('version: 1\nskill:\n  lint:\n    strict: true\n')).toEqual({
      hasPluginsField: false,
      plugins: [],
    });
    expect(parseAgoreConfig('plugins:\n')).toEqual({ hasPluginsField: true, plugins: [] });
    expect(parseAgoreConfig('')).toEqual({ hasPluginsField: false, plugins: [] });
  });

  it('throws on invalid YAML, non-mapping top level, or invalid plugins type', () => {
    expect(() => parseAgoreConfig('plugins: [unclosed')).toThrow(/Failed to parse agore.yaml/);
    expect(() => parseAgoreConfig('- skill\n- eval\n')).toThrow(/expected a YAML mapping/);
    expect(() => parseAgoreConfig('plugins: 42\n')).toThrow(/"plugins" must be a mapping or a list/);
  });

  it('loads an existing file and reports a missing file cleanly', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-config-'));
    try {
      const missing = await loadAgoreConfig(path.join(dir, 'missing.yaml'));
      expect(missing.exists).toBe(false);
      expect(missing.plugins).toEqual([]);

      const configPath = path.join(dir, 'agore.yaml');
      await fs.writeFile(configPath, 'plugins:\n  skill: "0.4"\n');
      const loaded = await loadAgoreConfig(configPath);
      expect(loaded.exists).toBe(true);
      expect(loaded.plugins).toEqual([{ name: 'skill', constraint: '0.4' }]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('resolvePluginRequests', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'setup-agore-plugins-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function writeConfig(content: string): Promise<string> {
    const configPath = path.join(dir, 'agore.yaml');
    await fs.writeFile(configPath, content);
    return configPath;
  }

  it('falls back to agore.yaml plugins when input is empty', async () => {
    const configPath = await writeConfig('plugins:\n  skill: "0.4"\n  eval: 0.2\n');
    const resolved = await resolvePluginRequests({ input: '', configPath, cwd: dir });
    expect(resolved.source).toBe('config');
    expect(resolved.configExists).toBe(true);
    expect(resolved.configHadPlugins).toBe(true);
    expect(resolved.requests.map((request) => [request.definition.key, request.constraint])).toEqual([
      ['skill', '0.4'],
      ['eval', '0.2'],
    ]);
  });

  it('succeeds without plugins when agore.yaml is missing or has no plugins field', async () => {
    const missing = await resolvePluginRequests({ input: '', configPath: path.join(dir, 'agore.yaml'), cwd: dir });
    expect(missing.requests).toEqual([]);
    expect(missing.configExists).toBe(false);
    expect(missing.source).toBe('config');

    const configPath = await writeConfig('version: 1\nskill:\n  lint:\n    strict: true\n');
    const noPlugins = await resolvePluginRequests({ input: '', configPath, cwd: dir });
    expect(noPlugins.requests).toEqual([]);
    expect(noPlugins.configExists).toBe(true);
    expect(noPlugins.configHadPlugins).toBe(false);
  });

  it('inherits version pins from agore.yaml for input plugins without a constraint', async () => {
    const configPath = await writeConfig('plugins:\n  skill: "0.4"\n  eval: v0.2.1\n');
    const resolved = await resolvePluginRequests({
      input: 'skill\neval@0.3\nacme/agore-foo',
      configPath,
      cwd: dir,
    });
    expect(resolved.source).toBe('input');
    expect(resolved.requests.map((request) => [request.definition.key, request.constraint])).toEqual([
      ['skill', '0.4'],
      ['eval', '0.3'],
      ['acme/agore-foo', 'latest'],
    ]);
  });

  it('explicit constraints override config pins and missing config defaults to latest', async () => {
    const configPath = await writeConfig('plugins:\n  skill: "0.4"\n');
    const override = await resolvePluginRequests({ input: 'skill@0.5', configPath, cwd: dir });
    expect(override.requests[0]?.constraint).toBe('0.5');

    const missing = await resolvePluginRequests({
      input: 'skill, eval@v1',
      configPath: path.join(dir, 'nope.yaml'),
      cwd: dir,
    });
    expect(missing.requests.map((request) => [request.definition.key, request.constraint])).toEqual([
      ['skill', 'latest'],
      ['eval', '1'],
    ]);
  });

  it('returns no plugins for none even when agore.yaml pins plugins', async () => {
    const configPath = await writeConfig('plugins:\n  skill: "0.4"\n  eval: "0.2"\n');
    const resolved = await resolvePluginRequests({ input: 'none', configPath, cwd: dir });
    expect(resolved.source).toBe('none');
    expect(resolved.requests).toEqual([]);
  });
});

describe('cache key and outputs', () => {
  const target = detectPlatform('linux', 'x64');

  it('builds a deterministic sorted cache key', () => {
    const key = buildPluginCacheKey(target, [
      { key: 'skill', version: '0.4.2' },
      { key: 'eval', version: 'v0.2.1' },
    ]);
    expect(key).toBe('setup-agore-v1-linux-x64-eval@0.2.1_skill@0.4.2');
    expect(key).toBe(
      buildPluginCacheKey(target, [
        { key: 'eval', version: '0.2.1' },
        { key: 'skill', version: '0.4.2' },
      ]),
    );
  });

  it('formats plugin versions as a sorted JSON object without v prefixes', () => {
    expect(
      formatPluginVersionsOutput([
        { key: 'skill', version: '0.4.2' },
        { key: 'eval', version: '0.2.1' },
      ]),
    ).toBe('{"eval":"0.2.1","skill":"0.4.2"}');
    expect(formatPluginVersionsOutput([])).toBe('{}');
  });
});
