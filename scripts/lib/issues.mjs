// Turns a dataset file (data/sample format) into normalized issues, as if imported into a project.
import { renderText } from './sample.mjs';

export function toIssues(dataset, prefix) {
  const keys = Object.fromEntries(dataset.issues.map((s, i) => [s.id, `${prefix}-${i + 1}`]));
  const links = Object.fromEntries(dataset.issues.map((s) => [s.id, []]));

  for (const l of dataset.links ?? []) {
    links[l.from].push({ type: l.type, direction: 'outward', key: keys[l.to] });
    links[l.to].push({ type: l.type, direction: 'inward', key: keys[l.from] });
  }

  const issues = dataset.issues.map((s, i) => ({
    id: String(10000 + i),
    key: keys[s.id],
    summary: s.summary,
    description: [...(s.description ?? []).map((p) => renderText(p, keys)), dataset.note].filter(Boolean).join('\n'),
    issueType: s.type,
    status: 'To Do',
    labels: dataset.label ? [dataset.label] : [],
    parentKey: s.parent ? keys[s.parent] : null,
    created: new Date(Date.UTC(2026, 10, 1, 9, i)).toISOString(),
    links: links[s.id],
  }));
  return { issues, keys };
}
