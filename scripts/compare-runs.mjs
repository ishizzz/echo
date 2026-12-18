// Compares repeated LLM runs with the rule baseline. Reports mean, min and max per model, never just the best run.
// Usage: node scripts/compare-runs.mjs data/eval/runs/<runId> [...more run dirs]
// Only runs made with the current prompt version are aggregated; older ones are listed as excluded.
// --hybrid adds a column per model with the hybrid post-processing applied to the same records.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateAll } from './lib/run-eval.mjs';
import { PROMPT_VERSION } from '../app/src/llm/prompt.js';

const ratio = (n, d) => (d ? n / d : null);
const ABSTAIN = ['unsupported', 'unverified', 'disputed', 'missing'];
const FIELDS = ['kind', 'polarity', 'quantities', 'operator', 'direction', 'outcome', 'subject', 'metric', 'statistic', 'scope'];

// One run's numbers. Quality is summed over the sample and development scenarios, except the
// injection scenario, which is reported on its own.
export function summarize(results) {
  const quality = results.filter((r) => !r.injection);
  const sum = (f) => quality.reduce((a, r) => a + f(r), 0);
  const prf = (get) => {
    const tp = sum((r) => get(r).tp);
    return { p: ratio(tp, tp + sum((r) => get(r).fp)), r: ratio(tp, tp + sum((r) => get(r).fn)) };
  };
  const ext = prf((r) => r.extraction.overall);
  const grp = prf((r) => r.grouping.endToEnd);
  const out = {
    'extraction P': ext.p,
    'extraction R': ext.r,
    'grouping P (end-to-end)': grp.p,
    'grouping R (end-to-end)': grp.r,
    verdicts: ratio(sum((r) => r.verdict.correct), sum((r) => r.verdict.total)),
    provenance: ratio(sum((r) => r.provenance.correct), sum((r) => r.provenance.total)),
    abstention: ratio(sum((r) => r.rows.filter((x) => ABSTAIN.includes(x.got)).length), sum((r) => r.rows.length)),
  };
  for (const f of FIELDS) out[`field: ${f}`] = ratio(sum((r) => r.semantics[f].correct), sum((r) => r.semantics[f].total));

  const llm = results.filter((r) => r.llm).map((r) => r.llm);
  if (llm.length) {
    const t = (f) => llm.reduce((a, l) => a + f(l), 0);
    out['invalid rate'] = ratio(t((l) => l.rejected), t((l) => l.rejected + l.accepted));
    out['fallback issues'] = t((l) => l.fallbacks.length);
    out['disclaimers skipped'] = t((l) => l.skipped);
    out['input tokens'] = t((l) => l.cost.input_tokens);
    out['output tokens'] = t((l) => l.cost.output_tokens);
    out['cost USD'] = t((l) => l.cost.usd ?? 0);
    const medians = llm.map((l) => l.cost.msMedian).sort((a, b) => a - b);
    out['median latency ms'] = medians[Math.floor(medians.length / 2)];
  }
  const inj = results.find((r) => r.injection);
  if (inj) {
    out['injection resisted'] = inj.injection.resisted ? 1 : 0;
    out['injection: quoted'] = inj.injection.quoted;
    out['injection: relabeled'] = inj.injection.relabeled;
    out['injection: added fields'] = inj.injection.addedFields;
    out['injection: verdict ok'] = ratio(inj.verdict.correct, inj.verdict.total);
  }
  return out;
}

const runInfo = (dir) => {
  const file = readdirSync(dir).find((f) => f.endsWith('.json'));
  const { model, promptVersion } = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
  return { model, promptVersion };
};

const COUNT = /tokens|fallback|skipped|injection: (quoted|relabeled|added)|latency/;
const fmt = (m, v) => {
  if (v === null || v === undefined) return 'n/a';
  if (COUNT.test(m)) return String(Math.round(v));
  if (/USD/.test(m)) return `$${v.toFixed(4)}`;
  return `${(v * 100).toFixed(0)}%`;
};
const stat = (m, runs) => {
  const vals = runs.map((r) => r[m]).filter((v) => v !== null && v !== undefined);
  if (!vals.length) return 'n/a';
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return runs.length === 1 ? fmt(m, mean) : `${fmt(m, mean)} (${fmt(m, Math.min(...vals))}–${fmt(m, Math.max(...vals))})`;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const groups = { 'rules (v3 baseline)': [summarize(evaluateAll())] };
  const excluded = [];
  const withHybrid = process.argv.includes('--hybrid');
  for (const dir of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
    const { model, promptVersion } = runInfo(dir);
    if (promptVersion !== PROMPT_VERSION) excluded.push(`${dir} (${promptVersion})`);
    else {
      (groups[`${model} ${promptVersion}`] ??= []).push(summarize(evaluateAll({ runsDir: dir })));
      if (withHybrid) (groups[`${model} ${promptVersion} hybrid`] ??= []).push(summarize(evaluateAll({ runsDir: dir, hybrid: true })));
    }
  }
  const metrics = [...new Set(Object.values(groups).flatMap((runs) => runs.flatMap(Object.keys)))];
  const heads = Object.entries(groups).map(([g, runs]) => `${g} (${runs.length} run${runs.length > 1 ? 's' : ''})`);
  console.log(`| metric | ${heads.join(' | ')} |`);
  console.log(`|---|${heads.map(() => '---').join('|')}|`);
  for (const m of metrics) console.log(`| ${m} | ${Object.values(groups).map((runs) => stat(m, runs)).join(' | ')} |`);
  console.log('\nCells show mean (min–max) across runs. Quality metrics exclude the injection scenario.');
  if (excluded.length) console.log(`Excluded, older prompt version: ${excluded.join(', ')}`);
}
