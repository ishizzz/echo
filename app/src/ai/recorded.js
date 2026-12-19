// Recorded AI demo: replays a saved Sonnet run on bundled synthetic scenarios. No model calls.
import { auditIssues } from '../engine-v2/index.js';
import { replayExtractor } from '../llm/extractor.js';
import { SCENARIOS } from '../eval/scenarios.js';
import { RECORDED_RUN } from '../data/recordedRun.js';
import { createHash } from 'node:crypto';
import { PIPELINE } from './audit.js';
import { annotateConnections } from './relations.js';
import { buildView } from '../view/model.js';

// Hash of the issue text the model saw. A recorded result is used only if the bundled issue still matches.
export const snapshotOf = (i) => createHash('sha256').update(JSON.stringify([i.key, i.issueType ?? null, i.summary ?? '', i.description ?? ''])).digest('hex').slice(0, 32);

export const recordedScenarios = () => Object.keys(RECORDED_RUN.scenarios).filter((s) => Object.hasOwn(SCENARIOS, s));
export const recordedScenarioList = () => recordedScenarios().map((id) => ({ id, name: RECORDED_RUN.names?.[id] ?? id }));

export function recordedAudit(scenario) {
  if (!recordedScenarios().includes(scenario)) return { ok: false, reason: 'Unknown recorded scenario.' };
  const issues = SCENARIOS[scenario];
  const recorded = RECORDED_RUN.scenarios[scenario];
  const run = {
    model: RECORDED_RUN.model,
    issues: Object.fromEntries(issues.map((i) => [i.key, recorded[i.key]?.snapshot === snapshotOf(i) ? recorded[i.key] : { args: null, error: 'issue text differs from the recorded snapshot' }])),
  };
  const { extractor, report } = replayExtractor(run, { hybrid: true });
  const name = RECORDED_RUN.names?.[scenario] ?? scenario;
  const audit = annotateConnections(auditIssues(issues, { scope: name, extractor }), issues);
  const fallback = report.fallbacks.map((f) => ({ key: f.key, reason: `no recorded model result (${f.error})` }));
  const fell = new Set(fallback.map((f) => f.key));
  const ai = issues.map((i) => i.key).filter((k) => !fell.has(k));
  return {
    ok: true,
    mode: 'recorded-ai',
    model: RECORDED_RUN.model,
    pipeline: PIPELINE,
    recordedOn: RECORDED_RUN.recordedOn,
    promptVersion: RECORDED_RUN.promptVersion,
    coverage: { total: issues.length, ai, fallback, complete: !fallback.length },
    audit,
    view: buildView(audit, issues, { sources: (key) => (ai.includes(key) ? 'ai' : 'rules'), linkable: false }),
  };
}
