// Compares engine v1 and v2 on saved outputs only (no model calls): the development scenarios and the
// held-out set, which is exposed after heldout-p1 and so reported as development data, not held-out performance.
// False-supported (Supported when gold is not) is reported apart from accuracy.
// Usage: node scripts/compare-engines.mjs [--out file.md]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { auditIssues as v1 } from '../app/src/engine/index.js';
import { auditIssues as v2 } from '../app/src/engine-v2/index.js';
import { evaluateAll } from './lib/run-eval.mjs';
import { dataset, gold, prefixOf, slugs, verifyIntegrity } from './lib/heldout.mjs';
import { METHODS, scoreSet } from './lib/score-set.mjs';

const integrity = verifyIntegrity();
const DEV_RUN = 'data/eval/runs/sonnet-202612182231-r1';
const HELDOUT_RUN = 'data/heldout/runs/heldout-p1';
const engines = { v1, v2 };

const tally = (rows) => ({
  correct: rows.filter((r) => r.ok).length,
  total: rows.length,
  falseSupported: rows.filter((r) => r.got === 'supported' && r.expected !== 'supported'),
});

function dev(audit) {
  const by = {
    rules: evaluateAll({ audit }),
    sonnet: evaluateAll({ audit, runsDir: DEV_RUN }),
    'sonnet-hybrid': evaluateAll({ audit, runsDir: DEV_RUN, hybrid: true }),
  };
  return Object.fromEntries(Object.entries(by).map(([m, rs]) => [m, tally(rs.flatMap((r) => r.rows.map((row) => ({ ...row, where: r.scenario }))))]));
}

function exposed(audit) {
  const projects = slugs().map((slug) => ({ slug, dataset: dataset(slug), labels: gold(slug), prefix: prefixOf(slug) }));
  const scenarios = {};
  let model;
  let promptVersion;
  for (const { slug } of projects) {
    const f = join(HELDOUT_RUN, `heldout-${slug}.json`);
    if (!existsSync(f)) continue;
    const r = JSON.parse(readFileSync(f, 'utf8'));
    ({ model, promptVersion } = r);
    scenarios[slug] = r.issues;
  }
  const res = scoreSet(projects, { model, promptVersion, scenarios }, { audit });
  return Object.fromEntries(METHODS.map((m) => [m, { ...tally(res[m].rows.map((r) => ({ ...r, where: r.slug }))), rows: res[m].rows, provenance: res[m].provenance }]));
}

const results = Object.fromEntries(Object.entries(engines).map(([name, audit]) => [name, { dev: dev(audit), exposed: exposed(audit) }]));
const cell = (t) => `${t.correct}/${t.total}`;
const lines = [
  '# Engine v1 vs v2 on saved outputs',
  '',
  `v1 frozen at ${integrity.tag} (${integrity.frozenFiles} files verified). No model calls. Gold labels at ${integrity.goldCommit}.`,
  '',
  '**The held-out set is exposed:** v2 was designed after seeing its errors, so these are development results, not independent held-out performance.',
  '',
  '| Set | Method | v1 verdicts | v2 verdicts | v1 false-supported | v2 false-supported |',
  '|---|---|---|---|---|---|',
];
for (const set of ['dev', 'exposed']) {
  for (const m of METHODS) {
    const a = results.v1[set][m];
    const b = results.v2[set][m];
    lines.push(`| ${set === 'dev' ? 'Development (11 claims)' : 'Exposed held-out (19 claims)'} | ${m} | ${cell(a)} | ${cell(b)} | ${a.falseSupported.length} | ${b.falseSupported.length} |`);
  }
}
lines.push('', '## False-supported verdicts', '');
for (const e of ['v1', 'v2']) for (const set of ['dev', 'exposed']) for (const m of METHODS) for (const r of results[e][set][m].falseSupported) lines.push(`- ${e} ${set} ${m}: ${r.where} "${r.name}" (gold ${r.expected})`);
lines.push('', '## Changed verdicts (exposed set)', '', '| Method | Claim | Gold | v1 | v2 |', '|---|---|---|---|---|');
for (const m of METHODS) {
  const before = results.v1.exposed[m].rows;
  for (const r of results.v2.exposed[m].rows) {
    const old = before.find((x) => x.name === r.name);
    if (old?.got !== r.got) lines.push(`| ${m} | ${r.name} | ${r.expected} | ${old?.ok ? '✓' : '✗'} ${old?.got} | ${r.ok ? '✓' : '✗'} ${r.got} |`);
  }
}
lines.push('', '## Changed verdicts (development set)', '');
for (const m of METHODS) {
  const ev = (audit) => (m === 'rules' ? evaluateAll({ audit }) : evaluateAll({ audit, runsDir: DEV_RUN, hybrid: m === 'sonnet-hybrid' }));
  const before = ev(v1).flatMap((r) => r.rows.map((x) => ({ ...x, where: r.scenario })));
  for (const r of ev(v2).flatMap((s) => s.rows.map((x) => ({ ...x, where: s.scenario })))) {
    const old = before.find((x) => x.where === r.where && x.name === r.name);
    if (old?.got !== r.got) lines.push(`- ${m} ${r.where} "${r.name}": gold ${r.expected}; v1 ${old?.got} → v2 ${r.got}`);
  }
}
const text = `${lines.join('\n')}\n`;
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
if (out) writeFileSync(out, text);
console.log(text);
