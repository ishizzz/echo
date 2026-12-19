#!/usr/bin/env node
// Rule-based audit of the fictional Release 2.4 demo workspace, as imported, and after the follow-up report.
// Uses the product engine and display model unchanged. Usage: node scripts/demo-audit.mjs [--followup]
import { readFileSync } from 'node:fs';
import { toIssues } from './lib/issues.mjs';
import { auditIssues } from '../app/src/engine-v2/index.js';
import { annotateConnections } from '../app/src/ai/relations.js';
import { buildView } from '../app/src/view/model.js';

export function demoDataset({ followup = false } = {}) {
  const d = JSON.parse(readFileSync(new URL('../data/demo/release-2.4.json', import.meta.url), 'utf8'));
  if (!followup) return { ...d, followup: undefined };
  const { links = [], ...issue } = d.followup;
  return { ...d, issues: [...d.issues, issue], links: [...d.links, ...links], followup: undefined };
}

export function demoAudit(options) {
  const { issues } = toIssues(demoDataset(options), 'LARK');
  const audit = annotateConnections(auditIssues(issues, { scope: 'Larkspur Release 2.4' }), issues);
  return { audit, view: buildView(audit, issues) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { view } = demoAudit({ followup: process.argv.includes('--followup') });
  const o = view.overview;
  console.log(`Issues ${o.issues} · claims ${o.claims} · confident but unproven ${o.confidentUnproven} · need attention ${o.attention} · supported ${o.supported}`);
  for (const f of view.findings) console.log(`\n[${f.label}] ${f.text}\n  ${f.evidence.note}\n  sources: ${f.sources}`);
}
