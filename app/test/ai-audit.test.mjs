// Live AI audit: gates, per-audit cap, single-job lock, no double billing, cache and fallback coverage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_MODEL, PER_AUDIT_USD, aiAuditResult, jobStatus, liveGate, planAudit, processEvent, startAudit } from '../src/ai/audit.js';
import { recordedAudit, recordedScenarios } from '../src/ai/recorded.js';
import { connectionOf } from '../src/ai/relations.js';
import { initLedger, ledgerSummary } from '../src/eval/budget.js';
import { TOOL_NAME } from '../src/llm/tool.js';

const ENV = { ECHO_LLM_EVAL: 'on', ECHO_LLM_EVAL_ACCOUNT: 'acc-1', ECHO_LLM_EVAL_INSTALL: 'install-1', ECHO_LLM_LIVE: 'on', ECHO_LLM_LIVE_PROJECTS: '100' };
const CONTEXT = { accountId: 'acc-1', installContext: 'install-1', environmentType: 'DEVELOPMENT' };
// Consumers have no user; the environment type is the Forge runtime's (see eval/environment.js).
const WORKER = { installContext: 'install-1', environmentType: 'DEVELOPMENT' };

function memoryStore() {
  const data = new Map();
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 2));
  return {
    data,
    get: async (k) => (await tick(), structuredClone(data.get(k))),
    delete: async (k) => (await tick(), data.delete(k)),
    set: async (k, v, opts) => {
      await tick();
      if (!/^[a-zA-Z0-9:._\-#]{1,500}$/.test(k)) throw new Error(`invalid key ${k}`);
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(k)) throw new Error('key exists');
      data.set(k, structuredClone(v));
    },
  };
}

function fakeChat() {
  let calls = 0;
  const chat = async (req) => {
    calls += 1;
    const text = req.messages.at(-1).content;
    const quote = /Summary: (.*)/.exec(text)[1];
    const statement = { quote, kind: 'assertion', polarity: 'affirmed', certainty: 'high', quantities: [] };
    return {
      choices: [{ finish_reason: 'tool_use', message: { content: '', tool_calls: [{ function: { name: TOOL_NAME, arguments: { statements: [statement] } } }] } }],
      usage: { input_tokens: 900, output_tokens: 120, total_tokens: 1020 },
    };
  };
  return { chat, count: () => calls };
}

const issue = (n, summary = `Checkout service handles ${n},000 users`) => ({
  id: String(1000 + n),
  key: `APP-${n}`,
  summary,
  description: 'Stated in planning.',
  issueType: 'Story',
  created: `2026-11-0${(n % 9) + 1}T00:00:00Z`,
  links: [],
});

function fakeQueue() {
  const events = [];
  return { events, push: async (batch, opts) => events.push(...batch.map((e) => ({ ...e, opts }))) };
}

async function setup(prior = 0) {
  const store = memoryStore();
  await initLedger(store, prior);
  return store;
}

const drain = (queue, deps) => Promise.all(queue.events.map((e) => processEvent(e.body, deps)));

test('paid audits need the eval gates, the live flag and an allowed project', () => {
  assert.equal(liveGate(ENV, CONTEXT, '100').ok, true);
  assert.equal(liveGate(ENV, CONTEXT, '200').ok, false);
  assert.equal(liveGate({ ...ENV, ECHO_LLM_LIVE: undefined }, CONTEXT, '100').ok, false);
  assert.equal(liveGate(ENV, { ...CONTEXT, accountId: 'other' }, '100').ok, false);
  assert.equal(liveGate(ENV, { ...CONTEXT, installContext: 'other' }, '100').ok, false);
  assert.equal(liveGate(ENV, { ...CONTEXT, environmentType: 'PRODUCTION' }, '100').ok, false);
});

test('the plan stays within the per-audit limit and marks the rest', async () => {
  const store = await setup();
  const issues = Array.from({ length: 20 }, (_, i) => issue(i + 1));
  const plan = await planAudit(issues, store);
  assert.ok(plan.maxUsd <= PER_AUDIT_USD, String(plan.maxUsd));
  assert.ok(plan.calls > 0 && plan.calls < 20);
  assert.equal(plan.skipped, 20 - plan.calls);
  assert.match(plan.rows.at(-1).reason, /per-audit limit/);
});

test('a job runs, caches results, and the audit reports exact coverage', async () => {
  const store = await setup();
  const issues = [issue(1), issue(2), issue(3)];
  const queue = fakeQueue();
  const f = fakeChat();
  const started = await startAudit({ projectId: '100', issues, store, env: ENV, context: CONTEXT, queue });
  assert.equal(started.ok, true);
  assert.equal(queue.events.length, 3);
  assert.deepEqual(queue.events[0].opts.concurrency, { key: 'echo-ai-audit', limit: 1 });
  await drain(queue, { store, env: ENV, context: WORKER, chat: f.chat });
  assert.equal(f.count(), 3);
  const status = await jobStatus(started.jobId, { store });
  assert.deepEqual([status.status, status.done, status.ai], ['done', 3, 3]);

  const res = await aiAuditResult({ issues, scope: 'APP', store, jobId: started.jobId });
  assert.equal(res.mode, 'live-ai');
  assert.deepEqual(res.coverage.ai, ['APP-1', 'APP-2', 'APP-3']);
  assert.equal(res.coverage.complete, true);
  assert.ok(Object.keys(res.audit.stats.extractors).every((k) => k.includes(AI_MODEL)));

  // Nothing left to call: a second start is free and makes no calls.
  const again = await startAudit({ projectId: '100', issues, store, env: ENV, context: CONTEXT, queue: fakeQueue() });
  assert.deepEqual([again.jobId, again.plan.calls, again.plan.cached], [null, 0, 3]);
});

test('a retried or duplicate event is never billed twice', async () => {
  const store = await setup();
  const queue = fakeQueue();
  const f = fakeChat();
  const { jobId } = await startAudit({ projectId: '100', issues: [issue(1)], store, env: ENV, context: CONTEXT, queue });
  const deps = { store, env: ENV, context: WORKER, chat: f.chat };
  await Promise.all([processEvent({ jobId, n: 0 }, deps), processEvent({ jobId, n: 0 }, deps), processEvent({ jobId, n: 0 }, deps)]);
  assert.equal(f.count(), 1);
  // Rejected duplicates reserve and are refunded in full: the net charge is one call.
  const net = [...store.data.entries()].filter(([k, v]) => k.startsWith('llm-spend:') && v.label?.includes(jobId)).reduce((a, [, v]) => a + v.deltaUsd, 0);
  assert.ok(net > 0 && net < 0.01, String(net));
  assert.equal((await jobStatus(jobId, { store })).ai, 1);
});

test('budget exhaustion falls back to rules, says why, and never reports complete', async () => {
  const store = await setup(1.99);
  const issues = [issue(1), issue(2)];
  const queue = fakeQueue();
  const f = fakeChat();
  const { jobId } = await startAudit({ projectId: '100', issues, store, env: ENV, context: CONTEXT, queue });
  await drain(queue, { store, env: ENV, context: WORKER, chat: f.chat });
  assert.equal(f.count(), 0);
  assert.equal((await jobStatus(jobId, { store })).status, 'done');
  const res = await aiAuditResult({ issues, scope: 'APP', store, jobId });
  assert.equal(res.coverage.complete, false);
  assert.equal(res.coverage.fallback.length, 2);
  assert.match(res.coverage.fallback[0].reason, /Spend ceiling/);
  assert.ok((await ledgerSummary(store)).totalUsd <= 2);
});

test('only one job runs at a time; the lock is released when it finishes', async () => {
  const store = await setup();
  const q1 = fakeQueue();
  const a = await startAudit({ projectId: '100', issues: [issue(1)], store, env: ENV, context: CONTEXT, queue: q1 });
  const b = await startAudit({ projectId: '100', issues: [issue(2)], store, env: ENV, context: CONTEXT, queue: fakeQueue() });
  assert.equal(a.ok, true);
  assert.match(b.reason, /Another AI audit is running/);
  await drain(q1, { store, env: ENV, context: WORKER, chat: fakeChat().chat });
  const c = await startAudit({ projectId: '100', issues: [issue(2)], store, env: ENV, context: CONTEXT, queue: fakeQueue() });
  assert.equal(c.ok, true);
});

test('concurrent starts admit exactly one job, including when taking over a stale lock', async () => {
  const store = await setup();
  const starts = await Promise.all(
    Array.from({ length: 10 }, (_, i) => startAudit({ projectId: '100', issues: [issue(i + 1)], store, env: ENV, context: CONTEXT, queue: fakeQueue() }))
  );
  assert.equal(starts.filter((r) => r.ok).length, 1);
  // 30 minutes later the first lock is stale: again exactly one starter wins, and the old job is stopped.
  const later = () => Date.now() + 30 * 60_000;
  const takeovers = await Promise.all(
    Array.from({ length: 10 }, (_, i) => startAudit({ projectId: '100', issues: [issue(i + 20)], store, env: ENV, context: CONTEXT, queue: fakeQueue(), now: later }))
  );
  assert.equal(takeovers.filter((r) => r.ok).length, 1);
  const first = starts.find((r) => r.ok).jobId;
  assert.equal((await store.get(`ai-job:${first}`)).status, 'stalled');
  const f = fakeChat();
  await processEvent({ jobId: first, n: 0 }, { store, env: ENV, context: WORKER, chat: f.chat });
  assert.equal(f.count(), 0, 'a stopped job makes no further calls');
});

test('one job never charges more than its per-audit limit, even with events in parallel and repeated', async () => {
  const store = await setup();
  const issues = Array.from({ length: 30 }, (_, i) => issue(i + 1));
  const queue = fakeQueue();
  const { jobId, plan } = await startAudit({ projectId: '100', issues, store, env: ENV, context: CONTEXT, queue });
  const f = fakeChat();
  const deps = { store, env: ENV, context: WORKER, chat: f.chat };
  await Promise.all([...queue.events, ...queue.events].map((e) => processEvent(e.body, deps)));
  const entries = [...store.data.entries()].filter(([k, v]) => k.startsWith('llm-spend:') && v.label?.includes(jobId));
  const net = entries.reduce((a, [, v]) => a + v.deltaUsd, 0);
  assert.equal(f.count(), plan.calls);
  assert.ok(net <= PER_AUDIT_USD + 1e-9, String(net));
});

test('the kill switch and a wrong installation stop the worker before any call', async () => {
  const store = await setup();
  const queue = fakeQueue();
  const f = fakeChat();
  const { jobId } = await startAudit({ projectId: '100', issues: [issue(1), issue(2)], store, env: ENV, context: CONTEXT, queue });
  await processEvent(queue.events[0].body, { store, env: ENV, context: { installContext: 'other' }, chat: f.chat });
  await store.set('llm-kill', { reason: 'test', at: 1 });
  await processEvent(queue.events[1].body, { store, env: ENV, context: WORKER, chat: f.chat });
  assert.equal(f.count(), 0);
  const res = await aiAuditResult({ issues: [issue(1), issue(2)], scope: 'APP', store, jobId });
  assert.deepEqual(res.coverage.ai, []);
});

test('an edited issue misses the cache; issues the viewer cannot see are never shown', async () => {
  const store = await setup();
  const queue = fakeQueue();
  await startAudit({ projectId: '100', issues: [issue(1), issue(2)], store, env: ENV, context: CONTEXT, queue });
  await drain(queue, { store, env: ENV, context: WORKER, chat: fakeChat().chat });
  const edited = { ...issue(1), description: 'Updated after review.' };
  const res = await aiAuditResult({ issues: [edited], scope: 'APP', store });
  assert.deepEqual(res.coverage.ai, []);
  assert.match(res.coverage.fallback[0].reason, /not analyzed by AI for this version/);
  assert.equal(res.coverage.total, 1);
  assert.ok(!JSON.stringify(res.audit).includes('APP-2'));
});

test('a refused start makes no calls and pushes nothing', async () => {
  const store = await setup();
  const queue = fakeQueue();
  const res = await startAudit({ projectId: '200', issues: [issue(1)], store, env: ENV, context: CONTEXT, queue });
  assert.equal(res.ok, false);
  assert.equal(queue.events.length, 0);
});

test('a recorded result is used only while the issue text matches its snapshot', async () => {
  const { SCENARIOS } = await import('../src/eval/scenarios.js');
  const original = SCENARIOS['pipeline-cutover'][1].description;
  SCENARIOS['pipeline-cutover'][1].description = `${original} Edited.`;
  try {
    const res = recordedAudit('pipeline-cutover');
    assert.equal(res.coverage.complete, false);
    assert.match(res.coverage.fallback[0].reason, /differs from the recorded snapshot/);
  } finally {
    SCENARIOS['pipeline-cutover'][1].description = original;
  }
  assert.equal(recordedAudit('pipeline-cutover').coverage.complete, true);
});

test('the recorded demo replays saved output and is labelled as recorded', () => {
  assert.ok(recordedScenarios().includes('pipeline-cutover'));
  const res = recordedAudit('pipeline-cutover');
  assert.deepEqual([res.mode, res.model, res.recordedOn], ['recorded-ai', 'claude-sonnet-5-5', '2026-12-18']);
  assert.ok(res.audit.claims.length > 0);
  assert.equal(recordedAudit('../x').ok, false);
});

test('provenance connections separate Jira links, key mentions and inferred matches', () => {
  const byKey = {
    'P-1': { key: 'P-1', summary: 'Capacity', description: 'Handles 8k.', links: [{ key: 'P-2' }] },
    'P-2': { key: 'P-2', summary: 'Plan', description: 'Per P-3, handles 8k.', links: [] },
    'P-3': { key: 'P-3', summary: 'Note', description: 'About 8k.', links: [] },
    'P-4': { key: 'P-4', summary: 'Load test', description: 'Measured 6,500.', links: [] },
  };
  const ids = ['P-1', 'P-2', 'P-3', 'P-4'];
  assert.deepEqual(connectionOf('P-1', ids, byKey), [{ kind: 'link', keys: ['P-2'] }]);
  assert.deepEqual(connectionOf('P-2', ids, byKey), [{ kind: 'link', keys: ['P-1'] }, { kind: 'mention', keys: ['P-3'] }]);
  assert.deepEqual(connectionOf('P-4', ids, byKey), [{ kind: 'inferred', keys: [] }]);
});

test('a worker event without a development environment type falls back to rules and never calls the model', async () => {
  const store = memoryStore();
  const queue = fakeQueue();
  const f = fakeChat();
  const { jobId } = await startAudit({ projectId: '100', issues: [issue(1)], store, env: ENV, context: CONTEXT, queue });
  await drain(queue, { store, env: ENV, context: { installContext: 'install-1' }, chat: f.chat });
  assert.equal(f.count(), 0);
  assert.equal((await store.get(`ai-job:${jobId}:r:0`)).status, 'rules');
});
