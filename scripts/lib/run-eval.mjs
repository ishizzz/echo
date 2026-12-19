// Evaluates every labeled scenario, with the rules or with recorded LLM runs from a directory.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { auditIssues } from '../../app/src/engine/index.js';
import { replayExtractor, runCost } from '../../app/src/llm/extractor.js';
import { toIssues } from './issues.mjs';
import { evaluateScenario } from './evaluate.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

export function evaluateAll({ runsDir = null, hybrid = false, audit = auditIssues } = {}) {
  return readdirSync(new URL('data/annotated/', root))
    .filter((f) => f.endsWith('.labels.json'))
    .sort()
    .map((file) => {
      const scenario = file.replace('.labels.json', '');
      const labels = read(`data/annotated/${file}`);
      const { issues, keys } = toIssues(read(labels.input), 'EVAL');
      const runFile = runsDir && resolve(runsDir, `${scenario}.json`);
      const run = runFile && existsSync(runFile) ? JSON.parse(readFileSync(runFile, 'utf8')) : null;
      const replay = run && replayExtractor(run, { hybrid });

      const started = performance.now();
      const result = audit(issues, { includeStatements: true, extractor: replay?.extractor });
      const ms = performance.now() - started;

      let llm = null;
      if (replay) {
        const accepted = result.statements.filter((s) => s.extractor !== 'rules').length;
        const rejected = replay.report.rejected.length;
        llm = {
          model: run.model,
          promptVersion: run.promptVersion,
          cost: runCost(run),
          accepted,
          rejected,
          invalidRate: rejected / Math.max(1, accepted + rejected),
          warnings: replay.report.warnings.length,
          fallbacks: replay.report.fallbacks,
          skipped: replay.report.skipped.length,
          hybridNotes: replay.report.hybrid,
          rejectedDetail: replay.report.rejected,
        };
      }
      return {
        scenario,
        split: labels.split,
        method: result.stats.extractors,
        llm,
        ms,
        ...evaluateScenario(labels, keys, result, replay?.report),
      };
    });
}
