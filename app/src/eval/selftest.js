// Deployed self-test of the paid-call safeguards. Never calls a model: the chat function is a sentinel
// that only counts calls and throws. Runs the real runEvalCall against real Forge storage, inside a
// throwaway key namespace, so the real ledger and kill switch are untouched.
import { runEvalCall } from './runner.js';
import { CEILING_USD, initLedger, kill, ledgerSummary, worstCase } from './budget.js';
import { LIMITS } from './limits.js';
import { buildRequest } from '../llm/extractor.js';
import { SCENARIOS } from './scenarios.js';

const PERSIST_KEY = 'llm-selftest-persist';
const MODEL = 'claude-sonnet-5-5';

const namespaced = (store, ns) => ({
  get: (k) => store.get(`${ns}${k}`),
  set: (k, v, o) => store.set(`${ns}${k}`, v, o),
});

export async function selfTest({ env, context, store, deployMarker }) {
  if (env.ECHO_LLM_EVAL !== 'on' || !context?.accountId || env.ECHO_LLM_EVAL_ACCOUNT !== context.accountId) return { ok: false };

  const report = {
    context: { installContext: context.installContext ?? null, environmentType: context.environmentType ?? null, cloudId: context.cloudId ?? null },
  };
  let modelCalls = 0;
  const sentinel = async () => {
    modelCalls += 1;
    throw new Error('self-test sentinel: no model call made');
  };
  // Pin to this installation for the test only; the sentinel guarantees nothing billable happens.
  const testEnv = { ...env, ECHO_LLM_EVAL_INSTALL: context.installContext, ECHO_LLM_KILL: undefined };
  const testContext = { ...context, environmentType: context.environmentType ?? 'DEVELOPMENT' };

  // Atomicity: room for 3.5 worst-case calls, 10 simultaneous requests. Expect exactly 3 admitted.
  const ns = `selftest:${Date.now()}:`;
  const s = namespaced(store, ns);
  const issue = SCENARIOS['pipeline-cutover'].find((i) => i.key === 'EVAL-5');
  const reserve = worstCase(buildRequest(issue, MODEL, LIMITS.maxOutputTokens), MODEL).usd;
  await initLedger(s, CEILING_USD - reserve * 3.5);
  const started = Date.now();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      runEvalCall({ scenario: 'pipeline-cutover', key: 'EVAL-5', model: MODEL, runId: `st${i}` }, { env: testEnv, context: testContext, chat: sentinel, store: s, log: () => {} })
    )
  );
  const ledger = await ledgerSummary(s);
  report.atomicity = {
    admitted: results.filter((r) => r.ok).length,
    sentinelCalls: modelCalls,
    totalUsd: ledger.totalUsd,
    ceilingUsd: CEILING_USD,
    underCeiling: ledger.totalUsd <= CEILING_USD + 1e-9,
    refusals: [...new Set(results.filter((r) => !r.ok).map((r) => r.reason.split(':')[0]))],
    ms: Date.now() - started,
  };
  report.atomicity.pass = report.atomicity.admitted === 3 && report.atomicity.sentinelCalls === 3 && report.atomicity.underCeiling;

  // Kill switch: latch it in the namespace, then a call must be refused before reaching the model.
  const k = namespaced(store, `${ns}k:`);
  await initLedger(k, 0);
  await kill(k, 'self-test');
  const before = modelCalls;
  const killed = await runEvalCall({ scenario: 'pipeline-cutover', key: 'EVAL-5', model: MODEL, runId: 'stk' }, { env: testEnv, context: testContext, chat: sentinel, store: k, log: () => {} });
  report.killSwitch = { refused: !killed.ok, reason: killed.reason ?? null, pass: !killed.ok && /switched off/.test(killed.reason) && modelCalls === before };

  // Persistence: the first run writes a marker; later runs (after a redeploy) must still read it.
  const marker = await store.get(PERSIST_KEY);
  if (!marker) await store.set(PERSIST_KEY, { firstDeploy: deployMarker, at: new Date().toISOString() });
  report.persistence = { previous: marker ?? null, currentDeploy: deployMarker };

  // The real ledger and kill switch, read only.
  report.realLedger = await ledgerSummary(store);
  report.realKill = (await store.get('llm-kill')) ?? null;
  report.ok = report.atomicity.pass && report.killSwitch.pass;
  console.log(`ECHO_SELFTEST ${JSON.stringify(report)}`);
  return report;
}
