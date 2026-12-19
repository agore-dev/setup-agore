import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { load } from 'js-yaml';
import { parseBooleanInput } from '../src/run';

describe('parseBooleanInput', () => {
  it('parses true/false case-insensitively and uses defaults for empty input', () => {
    expect(parseBooleanInput('true', false, 'cache')).toBe(true);
    expect(parseBooleanInput(' TRUE ', false, 'cache')).toBe(true);
    expect(parseBooleanInput('false', true, 'cache')).toBe(false);
    expect(parseBooleanInput('', true, 'cache')).toBe(true);
    expect(parseBooleanInput('   ', false, 'cache')).toBe(false);
  });

  it('rejects invalid boolean input', () => {
    expect(() => parseBooleanInput('yes', true, 'cache')).toThrow(/Input "cache" must be "true" or "false"/);
  });
});

interface ActionMetadata {
  name: string;
  runs: { using: string; main: string; post: string };
  inputs: Record<string, { default?: string }>;
  outputs: Record<string, unknown>;
}

describe('action metadata', () => {
  const root = process.cwd();
  const action = load(fs.readFileSync(path.join(root, 'action.yml'), 'utf8')) as ActionMetadata;

  it('declares the expected inputs, outputs, and Node 24 runtime', () => {
    expect(action.name).toBe('Setup Agore');
    expect(action.runs.using).toBe('node24');
    expect(action.runs.main).toBe('dist/index.js');
    expect(action.runs.post).toBe('dist/post.js');
    expect(Object.keys(action.inputs).sort()).toEqual([
      'cache',
      'config',
      'github-token',
      'plugins',
      'problem-matcher',
      'version',
    ]);
    expect(action.inputs.version.default).toBe('latest');
    expect(action.inputs.config.default).toBe('agore.yaml');
    expect(action.inputs.cache.default).toBe('true');
    expect(action.inputs['problem-matcher'].default).toBe('true');
    expect(Object.keys(action.outputs).sort()).toEqual(['cache-hit', 'plugins', 'version']);
  });

  it('ships the referenced bundle and matcher files', () => {
    expect(fs.existsSync(path.join(root, action.runs.main))).toBe(true);
    expect(fs.existsSync(path.join(root, action.runs.post))).toBe(true);
    expect(fs.existsSync(path.join(root, 'matchers', 'agore-skill.json'))).toBe(true);
  });
});
