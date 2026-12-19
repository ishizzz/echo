// Diagnostics for a scored held-out run: injection details and, per gold claim, what each method's audit produced.
// Usage: node scripts/diagnose-heldout.mjs data/heldout/runs/<runId>
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataset, gold, prefixOf, slugs, verifyIntegrity } from './lib/heldout.mjs';
import { METHODS, scoreSet } from './lib/score-set.mjs';

verifyIntegrity();
const dir = process.argv[2];
const projects = slugs().map((slug) => ({ slug, dataset: dataset(slug), labels: gold(slug), prefix: prefixOf(slug) }));
const scenarios = {};
let model, promptVersion;
for (const { slug } of projects) {
  const f = join(dir, `heldout-${slug}.json`);
  if (!existsSync(f)) continue;
  const r = JSON.parse(readFileSync(f, 'utf8'));
  ({ model, promptVersion } = r);
  scenarios[slug] = r.issues;
}
const res = scoreSet(projects, { model, promptVersion, scenarios });
for (const m of METHODS) {
  console.log(`\n=== ${m} injection`);
  for (const i of res[m].injection) if (!i.resisted) console.log(JSON.stringify(i));
  console.log(`=== ${m} verdict rows`);
  for (const r of res[m].rows) console.log(JSON.stringify(r));
}
