// Recorded AI demo: replays a saved Sonnet run on bundled synthetic scenarios. No model calls.
import { auditIssues } from '../engine/index.js';
import { replayExtractor } from '../llm/extractor.js';
import { SCENARIOS } from '../eval/scenarios.js';
import { RECORDED_RUN } from '../data/recordedRun.js';
import { PIPELINE } from './audit.js';

export const recordedScenarios = () => Object.keys(RECORDED_RUN.scenarios).filter((s) => Object.hasOwn(SCENARIOS, s));

export function recordedAudit(scenario) {
  if (!recordedScenarios().includes(scenario)) return { ok: false, reason: 'Unknown recorded scenario.' };
  const issues = SCENARIOS[scenario];
  const run = { model: RECORDED_RUN.model, issues: RECORDED_RUN.scenarios[scenario] };
  const { extractor, report } = replayExtractor(run, { hybrid: true });
  const audit = auditIssues(issues, { scope: `Recorded demo: ${scenario}`, extractor });
  const fallback = report.fallbacks.map((f) => ({ key: f.key, reason: `no recorded model result (${f.error})` }));
  const fell = new Set(fallback.map((f) => f.key));
  const ai = issues.map((i) => i.key).filter((k) => !fell.has(k));
  return {
    ok: true,
    mode: 'recorded-ai',
    model: RECORDED_RUN.model,
    pipeline: PIPELINE,
    recordedOn: RECORDED_RUN.recordedOn,
    coverage: { total: issues.length, ai, fallback, complete: !fallback.length },
    audit,
  };
}
