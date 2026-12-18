// Dev-only LLM evaluation: one model call for one bundled synthetic issue.
// This is the only code path that may call a paid model. Gates, in order: kill switch, feature flag,
// account, installation, model, bundled scenario, one attempt per issue and run, then the spend ceiling.
// Storage, model and logging are injected so the policy can be tested without Forge.
import { buildRequest, callModel, toClaims, labelFor } from '../llm/extractor.js';
import { PROMPT_VERSION } from '../llm/prompt.js';
import { SCENARIOS } from './scenarios.js';
import { LIMITS, MODELS } from './limits.js';
import { BudgetError, CEILING_USD, initLedger, kill, killed, ledgerSummary, refund, reserve, trustedCost, worstCase } from './budget.js';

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
  if (context.environmentType && context.environmentType !== 'DEVELOPMENT') {
    return { ok: false, reason: 'Paid calls are only allowed in the development environment.' };
  }
  return { ok: true };
}

export function scenarioIssue(scenario, key) {
  return Object.hasOwn(SCENARIOS, scenario) ? (SCENARIOS[scenario].find((i) => i.key === key) ?? null) : null;
}

export const listScenarios = () => Object.fromEntries(Object.entries(SCENARIOS).map(([name, issues]) => [name, issues.map((i) => i.key)]));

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

  const { scenario, key, model, runId } = payload ?? {};
  if (!MODELS.includes(model)) return refuse(`Model must be one of ${MODELS.join(', ')}.`);
  if (typeof runId !== 'string' || !/^[\w-]{1,40}$/.test(runId)) return refuse('runId must be 1-40 letters, digits, - or _.');
  const issue = scenarioIssue(scenario, key);
  if (!issue) return refuse('Only bundled synthetic scenario issues can be sent to the model.');

  const request = buildRequest(issue, model, LIMITS.maxOutputTokens);
  const bound = worstCase(request, model);
  if (!bound) return refuse('Price or token bound unknown for this model.');
  if (bound.inputTokens - 1000 > LIMITS.maxRequestBytes) return refuse('Request is too large.');

  // One attempt per issue and run, claimed atomically, so a failed or duplicate call is never repeated.
  // Forge storage keys allow letters, digits and : . _ - # only.
  const label = `${runId}:${model}:${scenario}:${key}`;
  const attemptKey = `llm-eval-attempt:${label}`;
  const attemptId = `${now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await store.set(attemptKey, { id: attemptId, at: now() }, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (e) {
    const there = await store.get(attemptKey);
    if (there) throw new BudgetError(`Already attempted ${key} in run ${runId}. Start a new run to call it again.`);
    throw new BudgetError(`Could not record the attempt: ${e?.message ?? e}`);
  }

  const reservation = await reserve(store, { usd: bound.usd, label, limits: LIMITS, now: now() });
  if (reservation.refused) return refuse(reservation.refused);
  // Checked again after reserving, in case the switch was flipped meanwhile. The reservation stays charged.
  const offNow = await killed(store, env);
  if (offNow) return refuse(offNow);

  const result = await callModel(issue, { chat, model, request });
  result.attempts = 1;

  // Refund the unused part only if usage is complete and within the bound. Otherwise keep the worst
  // case charged; usage that breaks the bound also switches paid calls off until someone looks.
  let charged = bound.usd;
  let anomaly = null;
  if (!result.thrown) {
    const actual = trustedCost(result.usage, model, bound);
    if (actual === null) anomaly = `usage missing or outside the reserved bound for ${label}`;
    else {
      charged = actual;
      await refund(store, reservation, actual, label).catch(() => {
        charged = bound.usd;
      });
    }
  }
  if (anomaly) await kill(store, anomaly).catch(() => {});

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
    billing: result.thrown ? 'unknown' : anomaly ? 'anomaly' : 'settled',
  };
  logRecord(log, runId, scenario, key, record);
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
    scenarios: listScenarios(),
    ledger: await ledgerSummary(store),
  };
}
