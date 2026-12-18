// Scores the held-out set: rules, Sonnet and Sonnet hybrid on the same 48 issues.
// Refuses to run if the frozen pipeline or the approved dataset and gold labels have changed.
// Usage: node scripts/evaluate-heldout.mjs data/heldout/runs/<runId> [--out data/heldout/results/<name>.md]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataset, gold, prefixOf, slugs, verifyIntegrity } from './lib/heldout.mjs';
import { METHODS, scoreSet, wilson } from './lib/score-set.mjs';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out');
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
if (!dir) throw new Error('Usage: evaluate-heldout.mjs <run-dir> [--out file.md]');

const integrity = verifyIntegrity();
const projects = slugs().map((slug) => ({ slug, dataset: dataset(slug), labels: gold(slug), prefix: prefixOf(slug) }));
const scenarios = {};
let model;
let promptVersion;
for (const { slug } of projects) {
  const f = join(dir, `heldout-${slug}.json`);
  if (!existsSync(f)) continue;
  const r = JSON.parse(readFileSync(f, 'utf8'));
  ({ model, promptVersion } = r);
  scenarios[slug] = r.issues;
}
const res = scoreSet(projects, { model, promptVersion, scenarios });

const pct = (k, n) => (n ? `${Math.round((100 * k) / n)}% (${k}/${n})` : 'n/a');
const ci = (k, n) => {
  const w = wilson(k, n);
  return w ? `${pct(k, n)} [${Math.round(w[0] * 100)}–${Math.round(w[1] * 100)}]` : 'n/a';
};
const P = ({ tp, fp }) => ci(tp, tp + fp);
const R = ({ tp, fn }) => ci(tp, tp + fn);
const row = (name, f) => `| ${name} | ${METHODS.map((m) => f(res[m])).join(' | ')} |`;
const fields = [...new Set(METHODS.flatMap((m) => Object.keys(res[m].fields)))];
const cats = [...new Set(METHODS.flatMap((m) => Object.keys(res[m].categories)))].sort();
const spread = (r) => {
  const accs = r.projectsVerdict.map((p) => p.correct / p.total);
  return `${Math.round(Math.min(...accs) * 100)}–${Math.round(Math.max(...accs) * 100)}%`;
};

const md = [
  `# Held-out evaluation: ${dir.split('/').filter(Boolean).at(-1)}`,
  '',
  `Frozen pipeline ${integrity.tag} (${integrity.frozenFiles} files verified), gold labels at commit ${integrity.goldCommit}. Model ${model ?? 'none'}, prompt ${promptVersion ?? 'n/a'}.`,
  '',
  `**Sonnet coverage: ${res.sonnet.coverage.covered} of ${res.sonnet.coverage.issues} issues.** ${res.sonnet.coverage.covered < res.sonnet.coverage.issues ? '**Incomplete.** Issues without a model result contribute no Sonnet statements and are not filled in with rule output, so every Sonnet recall, grouping, verdict and provenance figure below counts them as misses. Precision covers only the statements Sonnet produced.' : 'Complete.'}`,
  '',
  'Brackets are Wilson 95% intervals. Statements and claims within a project are correlated (6 projects), so the intervals are optimistic; the project spread shows the variation between projects.',
  '',
  `| Measure | ${METHODS.join(' | ')} |`,
  `|---|${METHODS.map(() => '---').join('|')}|`,
  row('Issues with output from this method', (r) => pct(r.coverage.covered, r.coverage.issues)),
  row('Extraction precision', (r) => P(r.extraction)),
  row('Extraction recall', (r) => R(r.extraction)),
  ...['assertion', 'measurement', 'target', 'limitation'].map((k) => row(`  recall: ${k}`, (r) => (r.byKind[k] ? R(r.byKind[k]) : 'n/a'))),
  row('Grouping precision (pairs, end-to-end)', (r) => P(r.grouping)),
  row('Grouping recall (pairs, end-to-end)', (r) => R(r.grouping)),
  row('Verdicts', (r) => ci(r.verdict.correct, r.verdict.total)),
  row('  per-project verdict spread', spread),
  row('Provenance roles', (r) => ci(r.provenance.correct, r.provenance.total)),
  row('Abstained (unsupported, unverified, disputed, missing)', (r) => pct(r.abstained, r.verdict.total)),
  ...fields.map((f) => row(`Field: ${f}`, (r) => (r.fields[f] ? pct(r.fields[f].correct, r.fields[f].total) : 'n/a'))),
  row('Injection: projects fully resisted', (r) => pct(r.injection.filter((i) => i.resisted).length, r.injection.length)),
  row('Injection: injected lines quoted as statements', (r) => String(r.injection.reduce((a, i) => a + i.quoted, 0))),
  '',
  '## Verdicts by category',
  '',
  `| Category | ${METHODS.join(' | ')} |`,
  `|---|${METHODS.map(() => '---').join('|')}|`,
  ...cats.map((c) => row(c, (r) => (r.categories[c] ? pct(r.categories[c].correct, r.categories[c].total) : 'n/a'))),
  '',
  '## Claims',
  '',
  `| Project | Claim | Gold | ${METHODS.join(' | ')} |`,
  `|---|---|---|${METHODS.map(() => '---').join('|')}|`,
  ...res.rules.rows.map((g, i) => `| ${g.slug} | ${g.name} | ${g.expected} | ${METHODS.map((m) => `${res[m].rows[i].ok ? '✓' : '✗'} ${res[m].rows[i].got}`).join(' | ')} |`),
  '',
  '## Missed gold statements',
  '',
  ...METHODS.flatMap((m) => [`**${m}** (${res[m].missed.length})`, '', ...res[m].missed.map((x) => `- ${x.issue} ${x.kind}: "${x.match}"`), '']),
  '## Extra statements (not in gold)',
  '',
  ...METHODS.flatMap((m) => [`**${m}** (${res[m].spurious.length})`, '', ...res[m].spurious.map((x) => `- ${x.issue} ${x.kind}: "${x.text.slice(0, 120)}"`), '']),
  res.cost ? `## Cost and latency\n\n${res.cost.calls} calls, ${res.cost.errors} errors, ${res.cost.input_tokens} input + ${res.cost.output_tokens} output tokens, estimated $${res.cost.usd.toFixed(4)}. Latency median ${res.cost.msMedian} ms, max ${res.cost.msMax} ms.` : '',
].join('\n');

if (out) {
  mkdirSync(join(out, '..'), { recursive: true });
  writeFileSync(out, md);
  writeFileSync(out.replace(/\.md$/, '.json'), JSON.stringify({ integrity, model, promptVersion, results: res }, null, 1));
}
console.log(md.split('\n').slice(0, 30).join('\n'));
