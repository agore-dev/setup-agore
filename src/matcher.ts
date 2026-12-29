import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROBLEM_MATCHER_OWNERS = ['agore-skill-coded', 'agore-skill-plain', 'agore-skill-table'] as const;

export function getMatcherPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  let current = here;
  for (let depth = 0; depth < 5; depth++) {
    const candidate = path.join(current, 'matchers', 'agore-skill.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(here, '..', 'matchers', 'agore-skill.json');
}

export function addProblemMatcher(matcherPath: string = getMatcherPath()): string {
  if (!fs.existsSync(matcherPath)) {
    throw new Error(`Problem matcher file not found: ${matcherPath}`);
  }
  process.stdout.write(`::add-matcher::${matcherPath}\n`);
  return matcherPath;
}

export function removeProblemMatcher(owners: readonly string[] = PROBLEM_MATCHER_OWNERS): void {
  for (const owner of owners) {
    process.stdout.write(`::remove-matcher owner=${owner}::\n`);
  }
}
