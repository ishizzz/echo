// Dev-only LLM evaluation: one model call for one bundled synthetic issue.
// This is the only code path that may call a paid model. Gates, in order: kill switch, feature flag,
// account, installation, model, bundled scenario, one attempt per issue and run, then the spend ceiling.
// Storage, model and logging are injected so the policy can be tested without Forge.
import { toClaims, labelFor } from '../llm/extractor.js';
import { paidCall } from './paid.js';
import { PROMPT_VERSION } from '../llm/prompt.js';
import { SCENARIOS } from './scenarios.js';
import { HELDOUT } from './heldout.js';
import { LIMITS, MODELS } from './limits.js';
import { BudgetError, CEILING_USD, HELDOUT_CAP, capSummary, initLedger, kill, killed, ledgerSummary } from './budget.js';

const LOG_TAG = 'ECHO_EVAL';
const CHUNK = 1500;
const FALLBACK = 'rules';

// Variables are set only in development (forge variables set -e development), so other environments are off.
// The installation pin keeps the ledger global: Forge storage is per installation, so exactly one may spend.
export function gate(env, context) {
  if (env.ECHO_LLM_EVAL !== 'on') return { ok: false, reason: 'LLM evaluation is not enabled in this environment.' };
  if (!context?.accountId || env.ECHO_LLM_EVAL_ACCOUNT !== context.accountId) {
    return { ok: false, reason: 'This account is not allowed to run the LLM evaluation.' };
  }
  if (!context.installContext || env.ECHO_LLM_EVAL_INSTALL !== context.installContext) {
    return { ok: false, reason: 'Paid calls are not allowed on this installation.' };
  }
  // Fails closed: a missing or unknown environment type is treated as not development.
  if (context.environmentType !== 'DEVELOPMENT') {
    return { ok: false, reason: 'Paid calls are only allowed in the development environment.' };
  }
  return { ok: true };
}

// Held-out issues are reachable only with ECHO_LLM_EVAL_HELDOUT=on. Every held-out call counts toward one
// pass (fixed run id) and a separate $0.60 ceiling, so resuming never pays twice for an issue.
export const isHeldout = (scenario) => Object.hasOwn(HELDOUT, scenario);
export const heldoutRunId = (env) => `heldout-p${/^\d+$/.test(env.ECHO_LLM_EVAL_HELDOUT_PASS ?? '') ? env.ECHO_LLM_EVAL_HELDOUT_PASS : '1'}`;
const pool = (env) => ({ ...SCENARIOS, ...(env?.ECHO_LLM_EVAL_HELDOUT === 'on' ? HELDOUT : {}) });

export function scenarioIssue(scenario, key, env = {}) {
  const all = pool(env);
  return Object.hasOwn(all, scenario) ? (all[scenario].find((i) => i.key === key) ?? null) : null;
}

export const listScenarios = (env = {}) => Object.fromEntries(Object.entries(pool(env)).map(([name, issues]) => [name, issues.map((i) => i.key)]));

// Logs a record in chunks: "ECHO_EVAL <runId> <scenario> <key> <attempt> <part>/<total> <text>".
// scripts/fetch-eval-runs.mjs rebuilds the records from `forge logs`.
function logRecord(log, runId, scenario, key, record) {
  const text = JSON.stringify(record);
  const total = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < total; i += 1) {
    log(`${LOG_TAG} ${runId} ${scenario} ${key} ${record.attempts} ${i + 1}/${total} ${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  }
}

const refuse = (reason) => ({ ok: false, reason, fallback: FALLBACK });

export async function runEvalCall(payload, { env, context, chat, store, log = console.log, now = Date.now }) {
  try {
    return await guardedCall(payload, { env, context, chat, store, log, now });
  } catch (e) {
    // Storage failures and anything unexpected refuse the call. Nothing here retries.
    return refuse(e instanceof BudgetError ? e.message : `Refused: ${e?.message ?? e}`);
  }
}

async function guardedCall(payload, { env, context, chat, store, log, now }) {
  const off = await killed(store, env);
  if (off) return refuse(off);
  const g = gate(env, context);
  if (!g.ok) return refuse(g.reason);

  const { scenario, key, model } = payload ?? {};
  const heldout = isHeldout(scenario);
  if (heldout && env.ECHO_LLM_EVAL_HELDOUT !== 'on') return refuse('The held-out evaluation is not enabled (ECHO_LLM_EVAL_HELDOUT).');
  if (heldout && model !== 'claude-sonnet-5-5') return refuse('The held-out evaluation is approved for claude-sonnet-5-5 only.');
  const runId = heldout ? heldoutRunId(env) : payload?.runId;
  if (!MODELS.includes(model)) return refuse(`Model must be one of ${MODELS.join(', ')}.`);
  if (typeof runId !== 'string' || !/^[\w-]{1,40}$/.test(runId)) return refuse('runId must be 1-40 letters, digits, - or _.');
  const issue = scenarioIssue(scenario, key, env);
  if (!issue) return refuse('Only bundled synthetic scenario issues can be sent to the model.');

  // Forge storage keys allow letters, digits and : . _ - # only.
  const label = `${runId}:${model}:${scenario}:${key}`;
  const call = await paidCall({ issue, model, label, attemptKey: `llm-eval-attempt:${label}`, store, env, chat, now, cap: heldout ? HELDOUT_CAP : null });
  if (call.refused) {
    if (heldout) await store.set(`llm-eval-result:${label}`, { status: call.capReached ? 'cap' : 'refused', reason: call.refused, at: now() }).catch(() => {});
    return { ...refuse(call.refused), capReached: Boolean(call.capReached) };
  }
  const { result, bound, charged, billing, anomaly } = call;
  result.attempts = 1;

  const checked = result.args ? toClaims(result.args, issue, labelFor(model)) : { claims: [], rejected: [], warnings: [] };
  const record = {
    model,
    promptVersion: PROMPT_VERSION,
    args: result.args,
    raw: result.raw,
    error: result.error,
    usage: result.usage,
    ms: result.ms,
    attempts: 1,
    reservedUsd: bound.usd,
    chargedUsd: charged,
    billing,
  };
  logRecord(log, runId, scenario, key, record);
  // Saved for resuming: a settled result is never requested again in this pass.
  if (heldout) await store.set(`llm-eval-result:${label}`, { status: result.args ? 'done' : 'failed', billing, at: now(), record }).catch(() => {});
  return {
    ok: true,
    record,
    retryable: false,
    stop: Boolean(anomaly),
    summary: { accepted: checked.claims.length, rejected: checked.rejected.length, warnings: checked.warnings.length },
    ledger: await ledgerSummary(store),
  };
}

// Creates the ledger once, starting from the spend already billed (ECHO_LLM_PRIOR_SPEND_USD).
export async function initBudget({ env, context, store }) {
  try {
    const g = gate(env, context);
    if (!g.ok) return { ok: false, reason: g.reason };
    if (!/^\d+(\.\d+)?$/.test(env.ECHO_LLM_PRIOR_SPEND_USD ?? '')) return { ok: false, reason: 'Set ECHO_LLM_PRIOR_SPEND_USD first.' };
    await initLedger(store, Number(env.ECHO_LLM_PRIOR_SPEND_USD));
    return { ok: true, ledger: await ledgerSummary(store) };
  } catch (e) {
    return { ok: false, reason: `Ledger already exists or storage failed: ${e?.message ?? e}` };
  }
}

// Emergency stop. Any allowed account can switch paid calls off; only a code or storage change turns them back on.
export async function killSwitch({ env, context, store }) {
  if (env.ECHO_LLM_EVAL !== 'on' || !context?.accountId || env.ECHO_LLM_EVAL_ACCOUNT !== context.accountId) return { ok: false };
  await kill(store, `switched off by ${context.accountId}`);
  return { ok: true };
}

export async function evalStatus({ env, context, store }) {
  // Only reveals anything when the flag is on, so other environments show nothing.
  if (env.ECHO_LLM_EVAL !== 'on') return { enabled: false };
  const g = gate(env, context);
  const base = { enabled: true, allowed: g.ok, reason: g.ok ? null : g.reason };
  if (env.ECHO_LLM_EVAL_ACCOUNT !== context?.accountId) return { ...base, accountId: context?.accountId };
  let off;
  try {
    off = await killed(store, env);
  } catch {
    off = 'Kill switch state unknown (storage error).';
  }
  return {
    ...base,
    accountOk: true,
    accountId: context.accountId,
    installContext: context.installContext ?? null,
    killed: off,
    models: MODELS,
    limits: { ...LIMITS, ceilingUsd: CEILING_USD },
    scenarios: listScenarios(env),
    ledger: await ledgerSummary(store),
    heldout: env.ECHO_LLM_EVAL_HELDOUT === 'on' ? { runId: heldoutRunId(env), cap: await capSummary(store, HELDOUT_CAP) } : null,
  };
}

// Which held-out issues this pass has already settled, failed or refused, so a resumed run skips them.
export async function heldoutState({ env, context, store }) {
  const g = gate(env, context);
  if (!g.ok || env.ECHO_LLM_EVAL_HELDOUT !== 'on') return { ok: false, reason: g.reason ?? 'The held-out evaluation is not enabled.' };
  const runId = heldoutRunId(env);
  const issues = {};
  for (const [scenario, list] of Object.entries(HELDOUT)) {
    for (const { key } of list) {
      const label = `${runId}:claude-sonnet-5-5:${scenario}:${key}`;
      const saved = await store.get(`llm-eval-result:${label}`);
      const attempted = saved ? null : await store.get(`llm-eval-attempt:${label}`);
      // Refused calls never reached the model (no attempt was claimed), so they stay resumable.
      const status = saved && ['done', 'failed'].includes(saved.status) ? saved.status : attempted ? 'attempted, outcome not saved' : 'pending';
      issues[`${scenario}/${key}`] = status;
    }
  }
  return { ok: true, runId, cap: await capSummary(store, HELDOUT_CAP), ledger: await ledgerSummary(store), issues };
}
