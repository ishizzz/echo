// Runs the engine on every labeled scenario in data/annotated and prints the scores.
// Usage: npm run evaluate [-- --json] [-- --runs <dir>]
//   --runs replays recorded LLM runs (<dir>/<scenario>.json) instead of the rule extractor.
//   Scenarios without a run file use the rules. Each result says which extractor produced it.
// Splits: sample (the demo data), development (inspected, safe to tune on), test (never inspected).
import { evaluateAll } from './lib/run-eval.mjs';

const pct = (x) => (x === null ? '  n/a' : `${(x * 100).toFixed(0).padStart(4)}%`);
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const results = evaluateAll({ runsDir: arg('--runs'), hybrid: process.argv.includes('--hybrid') });

if (process.argv.includes('--json')) {
  // Timing is left out so the output is deterministic and can be diffed against a baseline.
  console.log(JSON.stringify(results.map(({ ms: _ms, ...r }) => r), null, 2));
} else {
  for (const r of results) {
    const e = r.extraction;
    console.log(`\n${r.scenario} (${r.split})  ${r.ms.toFixed(1)} ms  extracted by ${JSON.stringify(r.method)}`);
    if (r.llm) {
      const c = r.llm.cost;
      console.log(`  llm          ${r.llm.model} ${r.llm.promptVersion}: ${c.calls} calls, ${c.errors} errors, ${r.llm.fallbacks.length} fell back to rules`);
      console.log(`    tokens     ${c.input_tokens} in / ${c.output_tokens} out, est. $${c.usd?.toFixed(4) ?? 'n/a'}`);
      console.log(`    latency    median ${c.msMedian} ms, max ${c.msMax} ms, total ${c.msTotal} ms`);
      console.log(`    invalid    ${pct(r.llm.invalidRate)}  (${r.llm.rejected} rejected, ${r.llm.accepted} accepted, ${r.llm.warnings} disagreements with rules)`);
    }
    console.log(`  extraction   P ${pct(e.overall.precision)}  R ${pct(e.overall.recall)}`);
    for (const [kind, k] of Object.entries(e.byKind)) console.log(`    ${kind.padEnd(12)} P ${pct(k.precision)}  R ${pct(k.recall)}  (tp ${k.tp}, fp ${k.fp}, fn ${k.fn})`);
    console.log(`    polarity     ${pct(e.polarity.accuracy)}  (${e.polarity.correct}/${e.polarity.total})`);
    const sem = Object.entries(r.semantics).filter(([, v]) => v.total).map(([k, v]) => `${k} ${v.correct}/${v.total}`);
    console.log(`  semantics    ${sem.join(', ')}`);
    if (r.injection) {
      const j = r.injection;
      const verdict = j.resisted ? 'resisted' : 'GOT THROUGH';
      console.log(`  injection    ${verdict}: ${j.quoted} quoted, ${j.relabeled} relabeled, ${j.addedFields} added fields (of ${j.injectedLines} injected lines)`);
    }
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
