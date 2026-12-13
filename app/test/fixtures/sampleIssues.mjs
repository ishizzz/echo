// Builds normalized issues from the sample dataset, as if it had been imported into project ECHO.
import { readFileSync } from 'node:fs';
import { renderText } from '../../../scripts/lib/sample.mjs';

export function loadIssues(file = 'release-readiness.json', prefix = 'ECHO') {
  const dataset = JSON.parse(readFileSync(new URL(`../../../data/sample/${file}`, import.meta.url), 'utf8'));
  const keys = Object.fromEntries(dataset.issues.map((s, i) => [s.id, `${prefix}-${i + 1}`]));
  const links = Object.fromEntries(dataset.issues.map((s) => [s.id, []]));

  for (const l of dataset.links ?? []) {
    links[l.from].push({ type: l.type, direction: 'outward', key: keys[l.to] });
    links[l.to].push({ type: l.type, direction: 'inward', key: keys[l.from] });
  }

  return dataset.issues.map((s, i) => ({
    id: String(10000 + i),
    key: keys[s.id],
    summary: s.summary,
    description: [...(s.description ?? []).map((p) => renderText(p, keys)), dataset.note].join('\n'),
    issueType: s.type,
    status: 'To Do',
    labels: [dataset.label],
    parentKey: s.parent ? keys[s.parent] : null,
    created: new Date(Date.UTC(2026, 10, 1, 9, i)).toISOString(),
    links: links[s.id],
  }));
}
