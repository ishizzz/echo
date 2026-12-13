// Runs the engine on every labeled scenario in data/annotated and prints the scores.
// Usage: npm run evaluate [-- --json]
// Splits: sample (the demo data), development (inspected, safe to tune on), test (never inspected).
import { readdirSync, readFileSync } from 'node:fs';
import { auditIssues } from '../app/src/engine/index.js';
import { toIssues } from './lib/issues.mjs';
import { evaluateScenario } from './lib/evaluate.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const pct = (x) => (x === null ? '  n/a' : `${(x * 100).toFixed(0).padStart(4)}%`);

const results = readdirSync(new URL('data/annotated/', root))
  .filter((f) => f.endsWith('.labels.json'))
  .sort()
  .map((file) => {
    const labels = read(`data/annotated/${file}`);
    const { issues, keys } = toIssues(read(labels.input), 'EVAL');
    const started = performance.now();
    const audit = auditIssues(issues, { includeStatements: true });
    const ms = performance.now() - started;
    return { scenario: file.replace('.labels.json', ''), split: labels.split, ms, ...evaluateScenario(labels, keys, audit) };
  });

if (process.argv.includes('--json')) {
  // Timing is left out so the output is deterministic and can be diffed against a baseline.
  console.log(JSON.stringify(results.map(({ ms: _ms, ...r }) => r), null, 2));
} else {
  for (const r of results) {
    const e = r.extraction;
    console.log(`\n${r.scenario} (${r.split})  ${r.ms.toFixed(1)} ms`);
    console.log(`  extraction   P ${pct(e.overall.precision)}  R ${pct(e.overall.recall)}`);
    for (const [kind, k] of Object.entries(e.byKind)) console.log(`    ${kind.padEnd(12)} P ${pct(k.precision)}  R ${pct(k.recall)}  (tp ${k.tp}, fp ${k.fp}, fn ${k.fn})`);
    console.log(`    polarity     ${pct(e.polarity.accuracy)}  (${e.polarity.correct}/${e.polarity.total})`);
    for (const [label, g] of [['grouping', r.grouping.conditional], ['  end-to-end', r.grouping.endToEnd]]) {
      console.log(`  ${label.padEnd(12)} P ${pct(g.precision)}  R ${pct(g.recall)}  (pairs tp ${g.tp}, fp ${g.fp}, fn ${g.fn})`);
    }
    console.log(`  verdicts     ${pct(r.verdict.accuracy)}  (${r.verdict.correct}/${r.verdict.total})`);
    console.log(`  provenance   ${pct(r.provenance.accuracy)}  (${r.provenance.correct}/${r.provenance.total} roles)`);
    console.log(`  abstention   ${pct(r.abstention.rate)}  (gold ${pct(r.abstention.expected).trim()})`);
    for (const row of r.rows) {
      const bad = row.roles.filter((x) => !x.ok).map((x) => `${x.issue} ${x.got}≠${x.expected}`);
      console.log(`    ${row.ok ? '✓' : '✗'} ${row.name}: ${row.got}${row.ok ? '' : ` (expected ${row.expected})`}${bad.length ? `; roles ${bad.join(', ')}` : ''}`);
    }
  }
}
