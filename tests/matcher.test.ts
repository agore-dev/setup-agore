import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getMatcherPath, PROBLEM_MATCHER_OWNERS, removeProblemMatcher } from '../src/matcher';

interface MatcherPattern {
  regexp: string;
  file: number;
  line?: number;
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
        line: pattern.line === undefined ? undefined : match[pattern.line],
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
      expect(PROBLEM_MATCHER_OWNERS).toContain(matcher.owner);
      expect(matcher.pattern.length).toBeGreaterThan(0);
    }
    expect(getMatcherPath()).toBe(fs.realpathSync(matcherPath));
  });

  it('uses unique matcher owners that match PROBLEM_MATCHER_OWNERS', () => {
    const owners = matcherJson.problemMatcher.map((matcher) => matcher.owner);
    expect(new Set(owners).size).toBe(owners.length);
    expect(owners).toEqual([...PROBLEM_MATCHER_OWNERS]);
  });

  it('removes every registered matcher owner in the post step', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      removeProblemMatcher();
      expect(write.mock.calls.map(([chunk]) => String(chunk))).toEqual(
        PROBLEM_MATCHER_OWNERS.map((owner) => `::remove-matcher owner=${owner}::\n`),
      );
    } finally {
      write.mockRestore();
    }
  });

  it('matches <file>:<line>:<col>: <severity> <CODE>: <message>', () => {
    expect(matchLine('SKILL.md:12:5: error SPEC-001: bad frontmatter')).toEqual({
      owner: 'agore-skill-coded',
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
      owner: 'agore-skill-coded',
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
      owner: 'agore-skill-plain',
      file: 'SKILL.md',
      line: '7',
      column: undefined,
      severity: 'error',
      code: undefined,
      message: 'generic failure',
    });
  });

  it('matches real agore-skill lint rounded table rows', () => {
    // Actual non-TTY output pads each cell and places the border directly
    // against the content: `\u2502demo-skill\u2502SPEC-003\u2502Error   \u2502...\u2502`.
    const row =
      '\u2502demo-skill\u2502SPEC-001\u2502Error   \u2502skills/demo-skill/SKILL.md\u2502missing description' +
      ' '.repeat(40) +
      '\u2502';
    expect(matchLine(row)).toEqual({
      owner: 'agore-skill-table',
      file: 'skills/demo-skill/SKILL.md',
      line: undefined,
      column: undefined,
      severity: 'Error',
      code: 'SPEC-001',
      message: 'missing description',
    });
  });

  it('matches table rows with optional spaces around cells', () => {
    const row = '\u2502 demo-skill \u2502 SPEC-001 \u2502 Error \u2502 skills/demo-skill/SKILL.md \u2502 missing description \u2502';
    expect(matchLine(row)).toEqual({
      owner: 'agore-skill-table',
      file: 'skills/demo-skill/SKILL.md',
      line: undefined,
      column: undefined,
      severity: 'Error',
      code: 'SPEC-001',
      message: 'missing description',
    });

    const warningRow =
      '\u2502demo-skill\u2502TRIG-001\u2502Warning \u2502SKILL.md\u2502description should clearly state trigger conditions\u2502';
    expect(matchLine(warningRow)).toEqual({
      owner: 'agore-skill-table',
      file: 'SKILL.md',
      line: undefined,
      column: undefined,
      severity: 'Warning',
      code: 'TRIG-001',
      message: 'description should clearly state trigger conditions',
    });
  });

  it('does not match table headers, borders, or summaries', () => {
    const border = `\u256d${'\u2500'.repeat(10)}\u252c${'\u2500'.repeat(8)}\u256e`;
    expect(matchLine(border)).toBeUndefined();
    expect(matchLine('\u2502Skill \u2502Rule \u2502Severity\u2502File \u2502Message \u2502')).toBeUndefined();
    expect(matchLine('1 error(s), 1 warning(s)')).toBeUndefined();
  });

  it('does not match unrelated output', () => {
    expect(matchLine('\u2713 No lint issues found.')).toBeUndefined();
    expect(matchLine('SKILL.md:12:5: debug SPEC-001: ignored')).toBeUndefined();
  });
});
