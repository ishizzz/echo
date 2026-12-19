#!/usr/bin/env node
// Writes the fictional Release 2.4 workspace as a CSV for Jira's built-in importer, plus the follow-up report as text.
// Keys in descriptions assume a new, empty project with the given key: issues are numbered in file order.
// Usage: node scripts/export-demo-csv.mjs [--key LARK]
import { readFileSync, writeFileSync } from 'node:fs';
import { renderText } from './lib/sample.mjs';

const args = process.argv.slice(2);
const key = args.includes('--key') ? args[args.indexOf('--key') + 1] : 'LARK';
if (!/^[A-Z][A-Z0-9_]+$/.test(key ?? '')) throw new Error(`Invalid project key: ${key}`);

const base = new URL('../data/demo/', import.meta.url);
const d = JSON.parse(readFileSync(new URL('release-2.4.json', base), 'utf8'));
const all = [...d.issues, d.followup];
const keys = Object.fromEntries(all.map((s, i) => [s.id, `${key}-${i + 1}`]));
const describe = (s) => [...s.description.map((p) => renderText(p, keys)), d.note].join('\n\n');

// Jira's importer maps each "Link <type>" column to that outward link type; values are Issue Id numbers.
const outward = (id, type) => d.links.filter((l) => l.from === id && l.type === type);
const linkCols = [...new Set(d.links.map((l) => l.type))].flatMap((type) =>
  Array.from({ length: Math.max(...d.issues.map((s) => outward(s.id, type).length)) }, (_, n) => [type, n])
);
const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const header = ['Issue Id', 'Parent Id', 'Issue Type', 'Summary', 'Description', 'Priority', 'Status', 'Labels', 'Labels', 'Component', ...linkCols.map(([type]) => `Link ${type}`)];
const rows = d.issues.map((s) => [
  s.id.slice(1),
  s.parent?.slice(1) ?? '',
  s.type,
  s.summary,
  describe(s),
  s.priority,
  s.status,
  d.label,
  `${d.label}-${s.id.toLowerCase()}`,
  s.area ?? '',
  ...linkCols.map(([type, n]) => outward(s.id, type)[n]?.to.slice(1) ?? ''),
]);
writeFileSync(new URL('release-2.4.csv', base), [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');

const f = d.followup;
const text = [
  `Follow-up validation evidence. Add this during the demo, then run the audit again. Expected key: ${keys[f.id]}.`,
  '',
  `Issue type: ${f.type}`,
  `Summary: ${f.summary}`,
  `Priority: ${f.priority}`,
  'Description:',
  describe(f),
  '',
  `Links: relates to ${f.links.map((l) => keys[l.to]).join(' and ')}`,
].join('\n');
writeFileSync(new URL('release-2.4-followup.txt', base), `${text}\n`);
console.log(`Wrote data/demo/release-2.4.csv (${rows.length} issues) and data/demo/release-2.4-followup.txt for project key ${key}.`);
