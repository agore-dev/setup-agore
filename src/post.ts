import * as core from '@actions/core';
import { removeProblemMatcher } from './matcher';

try {
  removeProblemMatcher();
} catch (error) {
  core.warning(error instanceof Error ? error.message : String(error));
}
