// Builds normalized issues from the sample dataset, as if it had been imported into project ECHO.
import { readFileSync } from 'node:fs';
import { toIssues } from '../../../scripts/lib/issues.mjs';

export function loadIssues(file = 'release-readiness.json', prefix = 'ECHO') {
  const dataset = JSON.parse(readFileSync(new URL(`../../../data/sample/${file}`, import.meta.url), 'utf8'));
  return toIssues(dataset, prefix).issues;
}
