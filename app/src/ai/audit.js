// Live AI-enhanced audit: Sonnet extraction plus hybrid checks, run as a background job.
// The resolver reads Jira as the user and hands the job issue snapshots; the job never reads Jira.
// Results are cached per issue snapshot and shown only after re-reading the issues as the viewer.
// Every paid call goes through eval/paid.js: attempt claim, global $2 ledger, kill switch, no retries.
import { createHash } from 'node:crypto';
import { auditIssues } from '../engine-v2/index.js';
import { extractClaims } from '../engine/claim.js';
import { labelFor, toClaims } from '../llm/extractor.js';
import { hybridize } from '../llm/hybrid.js';
import { PROMPT_VERSION } from '../llm/prompt.js';
import { gate } from '../eval/runner.js';
import { boundFor, paidCall } from '../eval/paid.js';
import { killed } from '../eval/budget.js';
import { annotateConnections } from './relations.js';
import { buildView } from '../view/model.js';

export const AI_MODEL = 'claude-sonnet-5-5';
export const PIPELINE = `${PROMPT_VERSION}+hybrid@freeze-sonnet-hybrid-v1+engine-v2`;
export const PER_AUDIT_USD = 0.25;
export const MAX_AI_ISSUES = 50;
export const QUEUE = 'echo-ai-audit';
const LOCK = 'ai-audit-lock';
const STALE_MS = 20 * 60_000;

// Paid calls need the eval gates (account, installation, development) plus the live flag and project allowlist.
export function liveGate(env, context, projectId) {
  const g = gate(env, context);
  if (!g.ok) return g;
  if (env.ECHO_LLM_LIVE !== 'on') return { ok: false, reason: 'AI-enhanced audit is not enabled on this site.' };
  const allowed = (env.ECHO_LLM_LIVE_PROJECTS ?? '').split(',').map((s) => s.trim());
  if (!allowed.includes(String(projectId))) return { ok: false, reason: 'AI-enhanced audit is not enabled for this project.' };
  return { ok: true };
}

// What the model sees, plus model and pipeline: a change to any of them misses the cache.
const snapshot = (i) => ({ id: i.id, key: i.key, issueType: i.issueType ?? null, summary: i.summary ?? '', description: i.description ?? '' });
export const snapshotHash = (issue) =>
  createHash('sha256').update(JSON.stringify([AI_MODEL, PIPELINE, snapshot(issue)])).digest('hex').slice(0, 32);
const cacheKey = (issue) => `ai-cache:${issue.id}:${snapshotHash(issue)}`;

// Which issues would be sent, in order, within the per-audit cap. Cached issues cost nothing.
export async function planAudit(issues, store) {
  let maxUsd = 0;
  let calls = 0;
  const rows = [];
  for (const issue of issues) {
    const cached = Boolean(await store.get(cacheKey(issue)));
    const b = cached ? null : boundFor(issue, AI_MODEL);
    let reason = null;
    if (!cached && !b) reason = 'too large for one model call';
    else if (!cached && (calls >= MAX_AI_ISSUES || maxUsd + b.bound.usd > PER_AUDIT_USD)) reason = `over the $${PER_AUDIT_USD} per-audit limit`;
    const call = !cached && !reason;
    if (call) {
      maxUsd += b.bound.usd;
      calls += 1;
    }
    rows.push({ key: issue.key, cached, call, reason, worstUsd: b?.bound.usd ?? 0 });
  }
  return { rows, calls, cached: rows.filter((r) => r.cached).length, skipped: rows.filter((r) => r.reason).length, maxUsd: Math.round(maxUsd * 1e4) / 1e4 };
}

// Single-job lock as numbered slots, each claimed atomically and never deleted, so two starters can't
// both take over a stale lock. Taking over a stale slot also stops that job's remaining events.
const slotKey = (n) => `${LOCK}:${n}`;
async function currentSlot(store) {
  let n = (await store.get(`${LOCK}-head`))?.n ?? 0;
  while (await store.get(slotKey(n + 1))) n += 1;
  return n;
}
async function acquireLock(store, jobId, now) {
  const n = await currentSlot(store);
  const held = n ? await store.get(slotKey(n)) : null;
  if (held && !held.released && now - held.at < STALE_MS) return null;
  try {
    await store.set(slotKey(n + 1), { jobId, at: now }, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch {
    return null; // someone else claimed it first
  }
  await store.set(`${LOCK}-head`, { n: n + 1 }).catch(() => {});
  if (held && !held.released) await markStalled(store, held.jobId);
  return n + 1;
}
async function releaseLock(store, jobId) {
  const job = await store.get(`ai-job:${jobId}`);
  const slot = job?.slot ? await store.get(slotKey(job.slot)) : null;
  if (slot?.jobId === jobId && !slot.released) await store.set(slotKey(job.slot), { ...slot, released: true });
}
async function markStalled(store, jobId) {
  const job = await store.get(`ai-job:${jobId}`);
  if (job?.status === 'running') await store.set(`ai-job:${jobId}`, { ...job, status: 'stalled' });
}

export async function startAudit({ projectId, issues, store, env, context, queue, now = Date.now }) {
  const g = liveGate(env, context, projectId);
  if (!g.ok) return { ok: false, reason: g.reason };
  const off = await killed(store, env);
  if (off) return { ok: false, reason: off };

  const plan = await planAudit(issues, store);
  if (!plan.calls) return { ok: true, jobId: null, plan };

  const jobId = `${now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slot = await acquireLock(store, jobId, now());
  if (!slot) return { ok: false, reason: 'Another AI audit is running. Try again when it finishes.' };

  const toCall = issues.filter((_, i) => plan.rows[i].call);
  try {
    await store.set(`ai-job:${jobId}`, { jobId, projectId, accountId: context.accountId, startedAt: now(), total: toCall.length, status: 'running', slot, maxUsd: plan.maxUsd });
    for (const [n, issue] of toCall.entries()) await store.set(`ai-job:${jobId}:s:${n}`, snapshot(issue));
    const events = toCall.map((_, n) => ({ body: { jobId, n } }));
    for (let i = 0; i < events.length; i += 50) await queue.push(events.slice(i, i + 50), { concurrency: { key: QUEUE, limit: 1 } });
  } catch (e) {
    await store.set(`ai-job:${jobId}`, { jobId, projectId, status: 'failed', slot, reason: String(e?.message ?? e) }).catch(() => {});
    await releaseLock(store, jobId).catch(() => {});
    return { ok: false, reason: 'Could not start the AI audit. No model calls were made.' };
  }
  return { ok: true, jobId, plan };
}

// One issue of a job. Never throws, so Forge doesn't retry it; the attempt key blocks double billing anyway.
export async function processEvent({ jobId, n }, { store, env, context, chat, now = Date.now }) {
  const resultKey = `ai-job:${jobId}:r:${n}`;
  const record = (status, reason = null) => store.set(resultKey, { status, reason, at: now() });
  try {
    if (await store.get(resultKey)) return;
    const job = await store.get(`ai-job:${jobId}`);
    const issue = await store.get(`ai-job:${jobId}:s:${n}`);
    if (!job || !issue || job.status !== 'running') return;
    const g = liveGate(env, { ...context, accountId: job.accountId }, job.projectId);
    const off = await killed(store, env);
    if (!g.ok || off) {
      await record('rules', g.reason ?? off);
    } else {
      const call = await paidCall({ issue, model: AI_MODEL, label: `live:${jobId}:${issue.key}`, attemptKey: `ai-attempt:${jobId}:${n}`, store, env, chat, now });
      if (call.refused) await record('rules', call.refused);
      else if (!call.result.args) await record('rules', `model call failed: ${call.result.error}`.slice(0, 300));
      else {
        await store.set(cacheKey(issue), { args: call.result.args, model: AI_MODEL, pipeline: PIPELINE, at: now(), ms: call.result.ms, usd: call.charged });
        await record('ai');
      }
    }
  } catch (e) {
    // A duplicate delivery of an event already being handled: leave its result to the first one.
    if (/Already attempted/.test(String(e?.message))) return;
    await record('rules', `job error: ${String(e?.message ?? e)}`.slice(0, 300)).catch(() => {});
  }
  await finishIfDone(jobId, store).catch(() => {});
}

async function results(jobId, total, store) {
  return Promise.all(Array.from({ length: total }, (_, n) => store.get(`ai-job:${jobId}:r:${n}`)));
}

async function finishIfDone(jobId, store) {
  const job = await store.get(`ai-job:${jobId}`);
  if (!job || job.status !== 'running') return;
  if ((await results(jobId, job.total, store)).every(Boolean)) {
    await store.set(`ai-job:${jobId}`, { ...job, status: 'done' });
    await releaseLock(store, jobId);
  }
}

export async function jobStatus(jobId, { store, now = Date.now }) {
  if (typeof jobId !== 'string' || !/^[\w-]{1,40}$/.test(jobId)) return { ok: false, reason: 'Unknown job.' };
  const job = await store.get(`ai-job:${jobId}`);
  if (!job) return { ok: false, reason: 'Unknown job.' };
  const rs = job.total ? await results(jobId, job.total, store) : [];
  let status = job.status;
  // A job that stopped making progress is reported as stalled, never as complete.
  if (status === 'running' && now() - job.startedAt > STALE_MS) {
    status = 'stalled';
    await store.set(`ai-job:${jobId}`, { ...job, status }).catch(() => {});
    await releaseLock(store, jobId).catch(() => {});
  }
  return { ok: true, jobId, status, total: job.total, done: rs.filter(Boolean).length, ai: rs.filter((r) => r?.status === 'ai').length };
}

// Builds the audit from issues the viewer can see now. Cached model output is used only when the
// snapshot, model and pipeline all match; every other issue falls back to rules, and says why.
export async function aiAuditResult({ issues, scope, store, truncated = false, jobId = null }) {
  const label = `${labelFor(AI_MODEL)}+hybrid`;
  const job = jobId ? await store.get(`ai-job:${jobId}`) : null;
  const jobReasons = {};
  if (job?.total) {
    const rs = await results(jobId, job.total, store);
    for (let n = 0; n < job.total; n += 1) {
      const s = await store.get(`ai-job:${jobId}:s:${n}`);
      if (s && rs[n]?.status === 'rules') jobReasons[s.key] = rs[n].reason;
    }
  }
  const cache = {};
  for (const issue of issues) cache[issue.key] = await store.get(cacheKey(issue));
  const fallback = [];
  const ai = [];
  const extractor = (issue) => {
    const hit = cache[issue.key];
    if (!hit) {
      fallback.push({ key: issue.key, reason: jobReasons[issue.key] ?? 'not analyzed by AI for this version of the issue' });
      return extractClaims(issue);
    }
    ai.push(issue.key);
    return hybridize(toClaims(hit.args, issue, label).claims, issue).claims;
  };
  const audit = annotateConnections(auditIssues(issues, { scope, extractor }), issues);
  const total = issues.length;
  return {
    ok: true,
    mode: 'live-ai',
    model: AI_MODEL,
    pipeline: PIPELINE,
    generatedAt: new Date().toISOString(),
    truncated,
    coverage: { total, ai, fallback, complete: ai.length === total && !truncated },
    audit,
    view: buildView(audit, issues, { sources: (key) => (ai.includes(key) ? 'ai' : 'rules') }),
  };
}
