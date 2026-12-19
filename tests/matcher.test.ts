import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getMatcherPath } from '../src/matcher';

interface MatcherPattern {
  regexp: string;
  file: number;
  line: number;
  column?: number;
  severity?: number;
  code?: number;
  message: number;
}

interface MatcherDefinition {
  owner: string;
  pattern: MatcherPattern[];
}

const matcherPath = path.resolve(process.cwd(), 'matchers', 'agore-skill.json');
const matcherJson = JSON.parse(fs.readFileSync(matcherPath, 'utf8')) as {
  problemMatcher: MatcherDefinition[];
};

function matchLine(line: string) {
  for (const matcher of matcherJson.problemMatcher) {
    for (const pattern of matcher.pattern) {
      const regex = new RegExp(pattern.regexp);
      const match = regex.exec(line);
      if (!match) continue;
      return {
        owner: matcher.owner,
        file: match[pattern.file],
        line: match[pattern.line],
        column: pattern.column === undefined ? undefined : match[pattern.column],
        severity: pattern.severity === undefined ? undefined : match[pattern.severity],
        code: pattern.code === undefined ? undefined : match[pattern.code],
        message: match[pattern.message],
      };
    }
  }
  return undefined;
}

describe('agore-skill problem matcher', () => {
  it('is a valid problem matcher JSON file discovered from the action root', () => {
    expect(Array.isArray(matcherJson.problemMatcher)).toBe(true);
    expect(matcherJson.problemMatcher.length).toBeGreaterThan(0);
    for (const matcher of matcherJson.problemMatcher) {
      expect(matcher.owner).toBe('agore-skill');
      expect(matcher.pattern.length).toBeGreaterThan(0);
    }
    expect(getMatcherPath()).toBe(fs.realpathSync(matcherPath));
  });

  it('matches <file>:<line>:<col>: <severity> <CODE>: <message>', () => {
    expect(matchLine('SKILL.md:12:5: error SPEC-001: bad frontmatter')).toEqual({
      owner: 'agore-skill',
      file: 'SKILL.md',
      line: '12',
      column: '5',
      severity: 'error',
      code: 'SPEC-001',
      message: 'bad frontmatter',
    });
  });

  it('matches file:line diagnostics without a column', () => {
    expect(matchLine('skills/demo/SKILL.md:3: warning TRIG-001: short description')).toEqual({
      owner: 'agore-skill',
      file: 'skills/demo/SKILL.md',
      line: '3',
      column: undefined,
      severity: 'warning',
      code: 'TRIG-001',
      message: 'short description',
    });
  });

  it('matches diagnostics without a rule code', () => {
    expect(matchLine('SKILL.md:7: error: generic failure')).toEqual({
      owner: 'agore-skill',
      file: 'SKILL.md',
      line: '7',
      column: undefined,
      severity: 'error',
      code: undefined,
      message: 'generic failure',
    });
  });

  it('does not match unrelated output', () => {
    expect(matchLine('✓ No lint issues found.')).toBeUndefined();
    expect(matchLine('SKILL.md:12:5: debug SPEC-001: ignored')).toBeUndefined();
  });
});
