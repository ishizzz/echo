// Rebuilds dev LLM evaluation records from `forge logs` into data/eval/runs/<runId>/<scenario>.json,
// the format `npm run evaluate -- --runs <dir>` replays. Usage: node scripts/fetch-eval-runs.mjs [since, e.g. 2h]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

export function parse(text) {
  const parts = new Map();
  for (const line of text.split('\n')) {
    const at = line.indexOf('ECHO_EVAL ');
    if (at < 0) continue;
    const m = /^ECHO_EVAL (\S+) (\S+) (\S+) (\d+) (\d+)\/(\d+) (.*)$/.exec(line.slice(at));
    if (!m) continue;
    const [, runId, scenario, key, attempt, part, total, chunk] = m;
    const id = `${runId}|${scenario}|${key}|${attempt}`;
    if (!parts.has(id)) parts.set(id, { runId, scenario, key, attempt: Number(attempt), total: Number(total), chunks: [] });
    parts.get(id).chunks[Number(part) - 1] = chunk;
  }
  const runs = {};
  let incomplete = 0;
  for (const p of parts.values()) {
    if (p.chunks.filter((c) => c !== undefined).length !== p.total) {
      incomplete += 1;
      continue;
    }
    const record = JSON.parse(p.chunks.join(''));
    const run = ((runs[p.runId] ??= {})[p.scenario] ??= { model: record.model, promptVersion: record.promptVersion, issues: {} });
    // Keep the latest attempt for each issue.
    if (!run.issues[p.key] || run.issues[p.key].attempts < record.attempts) run.issues[p.key] = record;
  }
  return { runs, incomplete };
}

function main() {
  const since = process.argv[2] ?? '24h';
  const out = execFileSync('forge', ['logs', '-e', 'development', '--since', since, '-n', '10000'], {
    cwd: new URL('../app/', import.meta.url),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const { runs, incomplete } = parse(out);
  for (const [runId, scenarios] of Object.entries(runs)) {
    // Held-out runs are kept apart from development runs.
    const dir = new URL(`../data/${runId.startsWith('heldout-') ? 'heldout' : 'eval'}/runs/${runId}/`, import.meta.url);
    mkdirSync(dir, { recursive: true });
    for (const [scenario, run] of Object.entries(scenarios)) {
      writeFileSync(new URL(`${scenario}.json`, dir), `${JSON.stringify(run, null, 2)}\n`);
      console.log(`${runId}/${scenario}.json: ${Object.keys(run.issues).length} issues`);
    }
  }
  if (incomplete) console.log(`${incomplete} records had missing log chunks and were skipped.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
