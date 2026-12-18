// Paid-call safeguards: gates, the global spend ceiling under concurrency, storage failures,
// bypass attempts, the kill switch and the log round trip. In-memory store and fake chat only.
import { HELDOUT } from '../src/eval/heldout.js';
import { heldoutState } from '../src/eval/runner.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runEvalCall, evalStatus, initBudget, killSwitch } from '../src/eval/runner.js';
import { CEILING_USD, initLedger, ledgerSummary, trustedCost, worstCase } from '../src/eval/budget.js';
import { LIMITS } from '../src/eval/limits.js';
import { SCENARIOS } from '../src/eval/scenarios.js';
import { buildRequest } from '../src/llm/extractor.js';
import { TOOL_NAME } from '../src/llm/tool.js';
import { buildScenarios, render } from '../../scripts/bundle-scenarios.mjs';
import { parse } from '../../scripts/fetch-eval-runs.mjs';

const INSTALL = 'ari:cloud:jira::site/abc';
const ENV = { ECHO_LLM_EVAL: 'on', ECHO_LLM_EVAL_ACCOUNT: 'acc-1', ECHO_LLM_EVAL_INSTALL: INSTALL, ECHO_LLM_PRIOR_SPEND_USD: '0' };
const CONTEXT = { accountId: 'acc-1', installContext: INSTALL, environmentType: 'DEVELOPMENT' };
const SONNET = 'claude-sonnet-5-5';
const job = (n = 5, over = {}) => ({ scenario: 'pipeline-cutover', key: `EVAL-${n}`, model: SONNET, runId: 'r1', ...over });
const ISSUE5 = SCENARIOS['pipeline-cutover'].find((i) => i.key === 'EVAL-5');
const RESERVE5 = worstCase(buildRequest(ISSUE5, SONNET, LIMITS.maxOutputTokens), SONNET).usd;
const near = (a, b) => Math.abs(a - b) < 1e-6;

// Async store with Forge's FAIL_IF_EXISTS semantics, random latency to interleave requests, and fault injection.
function memoryStore({ fail: failing = () => false } = {}) {
  const data = new Map();
  let armed = false; // faults start after setup
  const fail = (op, k) => armed && failing(op, k);
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  return {
    data,
    arm: () => {
      armed = true;
    },
    get: async (k) => {
      await tick();
      if (fail('get', k)) throw new Error('storage unavailable');
      return structuredClone(data.get(k));
    },
    set: async (k, v, opts) => {
      await tick();
      // Forge KVS key rules.
      if (!/^(?!\s+$)[a-zA-Z0-9:._\s\-#]{1,500}$/.test(k)) throw new Error(`invalid key ${k}`);
      if (fail('set', k)) throw new Error('storage unavailable');
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(k)) throw new Error('key exists');
      data.set(k, structuredClone(v));
    },
  };
}

const fakeChat = (usage = { input_tokens: 1500, output_tokens: 300 }) => {
  let calls = 0;
  const chat = async () => {
    calls += 1;
    return { choices: [{ finish_reason: 'tool_use', message: { content: '', tool_calls: [{ function: { name: TOOL_NAME, arguments: { statements: [] } } }] } }], usage };
  };
  return { chat, count: () => calls };
};

async function ready(prior = 0, opts) {
  const store = memoryStore(opts);
  await initLedger(store, prior);
  store.arm();
  return store;
}
const deps = (store, over = {}) => ({ env: ENV, context: CONTEXT, chat: fakeChat().chat, store, log: () => {}, ...over });

test('gates and bypass attempts are refused before any reservation or call', async () => {
  const store = await ready();
  const f = fakeChat();
  const cases = [
    [{}, { env: { ...ENV, ECHO_LLM_EVAL: 'off' } }],
    [{}, { context: { ...CONTEXT, accountId: 'someone-else' } }],
    [{}, { context: { ...CONTEXT, accountId: undefined } }],
    [{}, { env: { ...ENV, ECHO_LLM_EVAL_ACCOUNT: undefined }, context: { ...CONTEXT, accountId: undefined } }],
    [{}, { context: { ...CONTEXT, installContext: 'ari:cloud:jira::site/other' } }],
    [{}, { context: { ...CONTEXT, installContext: undefined } }],
    [{}, { env: { ...ENV, ECHO_LLM_EVAL_INSTALL: undefined }, context: { ...CONTEXT, installContext: undefined } }],
    [{}, { context: { ...CONTEXT, environmentType: 'PRODUCTION' } }],
    [{ model: 'claude-opus-5-5' }, {}],
    [{ model: 'gpt-4' }, {}],
    [{ scenario: 'live-jira', key: 'ECHO-1' }, {}],
    [{ scenario: '__proto__', key: 'EVAL-1' }, {}],
    [{ scenario: 'constructor', key: 'EVAL-1' }, {}],
    [{ key: 'EVAL-999' }, {}],
    [{ runId: '../../etc' }, {}],
    [{ runId: 'x'.repeat(41) }, {}],
  ];
  for (const [payload, over] of cases) {
    const res = await runEvalCall(job(5, payload), deps(store, { chat: f.chat, ...over }));
    assert.equal(res.ok, false, JSON.stringify([payload, over]));
    assert.equal(res.fallback, 'rules');
  }
  assert.equal(f.count(), 0);
  assert.equal((await ledgerSummary(store)).calls, 0);
});

test('client-sent limits, issue text or a higher ceiling are ignored', async () => {
  const store = await ready(CEILING_USD - RESERVE5 / 2);
  const f = fakeChat();
  const payload = { ...job(), ceilingUsd: 100, limits: { maxCallsTotal: 1e9 }, issue: { description: 'live data' } };
  const res = await runEvalCall(payload, deps(store, { chat: f.chat }));
  assert.equal(res.ok, false);
  assert.match(res.reason, /Spend ceiling/);
  assert.equal(f.count(), 0);
});

test('the paid model is imported only by the eval resolver and the AI audit worker, each passing it to one guarded call', () => {
  const files = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|jsx)$/.test(f)) files.push(p);
    }
  };
  walk(new URL('../src', import.meta.url).pathname);
  const importers = files.filter((f) => /from\s+['"]@forge\/llm['"]|require\(['"]@forge\/llm/.test(readFileSync(f, 'utf8')));
  const names = importers.map((f) => f.split('/src/')[1]).sort();
  assert.deepEqual(names, ['ai/consumer.js', 'resolvers/index.js']);
  const read = (name) => readFileSync(importers.find((f) => f.endsWith(name)), 'utf8');
  const resolver = read('resolvers/index.js');
  assert.equal(resolver.match(/\bchat\b/g).length, 2, 'chat is imported once and passed once');
  assert.match(resolver, /runEvalCall\(payload, \{ \.\.\.evalDeps\(context\), chat \}\)/);
  const worker = read('ai/consumer.js');
  assert.equal(worker.match(/\bchat\b/g).length, 2, 'chat is imported once and passed once');
  assert.match(worker, /processEvent\([^)]*chat \}\)/);
});

test('a missing or unreadable ledger or kill switch refuses the call', async () => {
  const f = fakeChat();
  assert.match((await runEvalCall(job(), deps(memoryStore(), { chat: f.chat }))).reason, /not initialized/);
  for (const op of ['get', 'set']) {
    const store = await ready(0, { fail: (o, k) => o === op && k.startsWith('llm-spend:') });
    assert.equal((await runEvalCall(job(), deps(store, { chat: f.chat }))).ok, false, op);
  }
  const killRead = await ready(0, { fail: (o, k) => o === 'get' && k === 'llm-kill' });
  assert.equal((await runEvalCall(job(), deps(killRead, { chat: f.chat }))).ok, false);
  const attemptWrite = await ready(0, { fail: (o, k) => o === 'set' && k.startsWith('llm-eval-attempt:') });
  assert.equal((await runEvalCall(job(), deps(attemptWrite, { chat: f.chat }))).ok, false);
  assert.equal(f.count(), 0);
});

test('the ledger is created once, from the prior billed spend, and cannot be reset lower', async () => {
  const store = memoryStore();
  assert.equal((await initBudget({ env: { ...ENV, ECHO_LLM_PRIOR_SPEND_USD: undefined }, context: CONTEXT, store })).ok, false);
  assert.equal((await initBudget({ env: { ...ENV, ECHO_LLM_PRIOR_SPEND_USD: '0.25' }, context: CONTEXT, store })).ok, true);
  assert.equal((await initBudget({ env: { ...ENV, ECHO_LLM_PRIOR_SPEND_USD: '0' }, context: CONTEXT, store })).ok, false);
  assert.equal((await initBudget({ env: ENV, context: { ...CONTEXT, accountId: 'x' }, store: memoryStore() })).ok, false);
  assert.equal((await ledgerSummary(store)).totalUsd, 0.25);
});

test('100 simultaneous requests never reserve past the ceiling', async () => {
  const store = await ready(CEILING_USD - RESERVE5 * 3.5);
  // Every call fails with unknown billing, so each keeps its full reservation.
  let calls = 0;
  const chat = async () => {
    calls += 1;
    throw new Error('timeout');
  };
  const results = await Promise.all(Array.from({ length: 100 }, (_, i) => runEvalCall(job(5, { runId: `c${i}` }), deps(store, { chat }))));
  assert.equal(results.filter((r) => r.ok).length, 3);
  assert.equal(calls, 3);
  assert.ok((await ledgerSummary(store)).totalUsd <= CEILING_USD + 1e-9);
});

test('simultaneous requests with refunds account exactly', async () => {
  const store = await ready(0);
  const f = fakeChat({ input_tokens: 1500, output_tokens: 300 });
  const keys = SCENARIOS['pipeline-cutover'].map((i) => i.key);
  const results = await Promise.all(keys.map((key) => runEvalCall({ ...job(), key }, deps(store, { chat: f.chat }))));
  assert.ok(results.every((r) => r.ok));
  const s = await ledgerSummary(store);
  assert.ok(near(s.totalUsd, ((1500 / 1e6) * 2 + (300 / 1e6) * 10) * keys.length), `${s.totalUsd}`);
  assert.equal(s.calls, keys.length);
});

test('the same issue in the same run is never called twice, even concurrently', async () => {
  const store = await ready();
  const f = fakeChat();
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => runEvalCall(job(), deps(store, { chat: f.chat }))));
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.ok(results.filter((r) => !r.ok).every((r) => /Already attempted/.test(r.reason)));
  assert.equal(f.count(), 1);
});

test('an exhausted budget refuses and falls back to the rules', async () => {
  const store = await ready(CEILING_USD);
  const f = fakeChat();
  const res = await runEvalCall(job(), deps(store, { chat: f.chat }));
  assert.deepEqual([res.ok, res.fallback], [false, 'rules']);
  assert.equal(f.count(), 0);
});

test('a thrown call keeps the full worst case charged and is never retried', async () => {
  const store = await ready();
  let calls = 0;
  const chat = async () => {
    calls += 1;
    throw new Error('timeout');
  };
  const res = await runEvalCall(job(), deps(store, { chat }));
  assert.equal(res.record.billing, 'unknown');
  assert.equal(res.retryable, false);
  assert.ok(near((await ledgerSummary(store)).totalUsd, RESERVE5));
  assert.equal((await runEvalCall(job(), deps(store, { chat }))).ok, false);
  assert.equal(calls, 1);
});

test('missing, negative or out-of-bound usage keeps the reserve and trips the kill switch', async () => {
  const bad = [null, { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 5 }, { input_tokens: 10, output_tokens: 10, total_tokens: 99 }, { input_tokens: -5, output_tokens: 10 }, { input_tokens: 10, output_tokens: 99_999 }, { input_tokens: '10', output_tokens: 1 }];
  for (const usage of bad) {
    const store = await ready();
    const res = await runEvalCall(job(), deps(store, { chat: fakeChat(usage).chat }));
    assert.equal(res.stop, true, JSON.stringify(usage));
    assert.ok(near((await ledgerSummary(store)).totalUsd, RESERVE5));
    assert.match((await runEvalCall(job(6), deps(store))).reason, /switched off/);
  }
});

test('a failed refund write keeps the worst case charged', async () => {
  let reserved = false;
  const store = await ready(0, {
    fail: (op, k) => {
      if (op !== 'set' || !k.startsWith('llm-spend:')) return false;
      if (!reserved) {
        reserved = true;
        return false;
      }
      return true;
    },
  });
  const res = await runEvalCall(job(), deps(store));
  assert.equal(res.record.chargedUsd, RESERVE5);
  assert.ok(near((await ledgerSummary(store)).totalUsd, RESERVE5));
});

test('kill switch: the storage latch and the environment variable both stop every call', async () => {
  const store = await ready();
  const f = fakeChat();
  assert.equal((await killSwitch({ env: ENV, context: { ...CONTEXT, accountId: 'x' }, store })).ok, false);
  assert.equal((await killSwitch({ env: ENV, context: CONTEXT, store })).ok, true);
  assert.match((await runEvalCall(job(), deps(store, { chat: f.chat }))).reason, /switched off/);
  const other = await ready();
  assert.match((await runEvalCall(job(), deps(other, { chat: f.chat, env: { ...ENV, ECHO_LLM_KILL: 'on' } }))).reason, /ECHO_LLM_KILL/);
  assert.equal(f.count(), 0);
});

test('the per-minute rate limit is enforced through the ledger', async () => {
  const store = await ready();
  const f = fakeChat();
  const jobs = ['a', 'b'].flatMap((runId) => SCENARIOS['pipeline-cutover'].map((i) => job(0, { key: i.key, runId })));
  const results = [];
  for (const j of jobs.slice(0, LIMITS.maxCallsPerMinute + 1)) results.push(await runEvalCall(j, deps(store, { chat: f.chat, now: () => 1_000_000 })));
  assert.equal(results.filter((r) => r.ok).length, LIMITS.maxCallsPerMinute);
  assert.match(results.at(-1).reason, /Rate limit/);
});

test('the worst case is bounded by request size and max output; unknown prices are refused', () => {
  const req = buildRequest(ISSUE5, SONNET, LIMITS.maxOutputTokens);
  const w = worstCase(req, SONNET);
  assert.ok(w.inputTokens >= JSON.stringify(req).length);
  assert.equal(w.outputTokens, LIMITS.maxOutputTokens);
  assert.equal(worstCase(req, 'unknown-model'), null);
  assert.equal(trustedCost({ input_tokens: 10, output_tokens: 10 }, 'unknown-model', w), null);
});

test('status reveals nothing when the flag is off, and the installation only to the allowed account', async () => {
  const store = await ready();
  assert.deepEqual(await evalStatus({ env: {}, context: CONTEXT, store }), { enabled: false });
  assert.equal((await evalStatus({ env: ENV, context: { ...CONTEXT, accountId: 'x' }, store })).installContext, undefined);
  const me = await evalStatus({ env: ENV, context: CONTEXT, store });
  assert.deepEqual([me.allowed, me.ledger.ok], [true, true]);
});

test('logged records rebuild into replayable run files', async () => {
  const store = await ready();
  const lines = [];
  await runEvalCall(job(), deps(store, { log: (l) => lines.push(`INFO 2026-12-13T00:00:00Z abc ${l}`) }));
  const { runs, incomplete } = parse(lines.join('\n'));
  assert.equal(incomplete, 0);
  assert.equal(runs.r1['pipeline-cutover'].model, SONNET);
  assert.deepEqual(runs.r1['pipeline-cutover'].issues['EVAL-5'].args, { statements: [] });
});

test('bundled scenarios are current, synthetic, and exclude any held-out test split', () => {
  const file = readFileSync(new URL('../src/eval/scenarios.js', import.meta.url), 'utf8');
  assert.equal(file, render(buildScenarios()), 'run node scripts/bundle-scenarios.mjs');
  for (const issues of Object.values(SCENARIOS)) for (const i of issues) assert.match(i.description, /Synthetic sample data/);
});

test('the deployed self-test passes on a correct store and never calls a model', async () => {
  const { selfTest } = await import('../src/eval/selftest.js');
  const store = memoryStore();
  store.arm();
  const r = await selfTest({ env: { ECHO_LLM_EVAL: 'on', ECHO_LLM_EVAL_ACCOUNT: 'acc-1' }, context: CONTEXT, store, deployMarker: '1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.realLedger.ok, false);
  assert.equal((await selfTest({ env: ENV, context: { ...CONTEXT, accountId: 'x' }, store })).ok, false);
});

// Held-out evaluation: separate flag, Sonnet only, fixed pass id, $0.60 ceiling, resumable.
const HENV = { ...ENV, ECHO_LLM_EVAL_HELDOUT: 'on' };
const firstHeldout = Object.keys(HELDOUT)[0];
const hjob = (i = 0, over = {}) => ({ scenario: firstHeldout, key: HELDOUT[firstHeldout][i].key, model: SONNET, runId: 'ignored', ...over });

test('held-out issues need their own flag and Sonnet', async () => {
  const store = await ready();
  const f = fakeChat();
  assert.match((await runEvalCall(hjob(), deps(store, { chat: f.chat }))).reason, /ECHO_LLM_EVAL_HELDOUT/);
  assert.match((await runEvalCall(hjob(0, { model: 'claude-haiku-5-5' }), deps(store, { env: HENV, chat: f.chat }))).reason, /Sonnet|sonnet/);
  assert.equal(f.count(), 0);
});

test('a held-out issue is paid for once per pass, whatever run id the client sends', async () => {
  const store = await ready();
  const f = fakeChat();
  const first = await runEvalCall(hjob(0, { runId: 'a' }), deps(store, { env: HENV, chat: f.chat }));
  assert.equal(first.ok, true);
  const again = await runEvalCall(hjob(0, { runId: 'b' }), deps(store, { env: HENV, chat: f.chat }));
  assert.match(again.reason, /Already attempted/);
  assert.equal(f.count(), 1);
  const state = await heldoutState({ env: HENV, context: CONTEXT, store });
  assert.equal(state.runId, 'heldout-p1');
  assert.equal(state.issues[`${firstHeldout}/${HELDOUT[firstHeldout][0].key}`], 'done');
  assert.equal(state.issues[`${firstHeldout}/${HELDOUT[firstHeldout][1].key}`], 'pending');
});

test('the $0.60 held-out ceiling stops the run and reports it, with worst-case reservations', async () => {
  const store = await ready();
  // Usage at the worst case keeps each reservation fully charged, so the ceiling is reached quickly.
  const all = Object.entries(HELDOUT).flatMap(([scenario, issues]) => issues.map((i) => ({ scenario, key: i.key, model: SONNET })));
  let stoppedAt = null;
  let calls = 0;
  for (const [n, job] of all.entries()) {
    const res = await runEvalCall(job, deps(store, { env: HENV, chat: async () => { calls += 1; throw new Error('billing unknown'); } }));
    if (res.capReached) {
      stoppedAt = n;
      assert.match(res.reason, /Held-out evaluation ceiling/);
      break;
    }
  }
  assert.ok(stoppedAt !== null && stoppedAt < all.length, 'the ceiling stops the run');
  const state = await heldoutState({ env: HENV, context: CONTEXT, store });
  assert.ok(state.cap.totalUsd <= 0.6, String(state.cap.totalUsd));
  assert.equal(calls, stoppedAt);
  assert.equal(Object.values(state.issues).filter((v) => v !== 'pending').length, stoppedAt, 'only issues that reached the model are settled');
  assert.ok(Object.values(state.issues).includes('pending'), 'coverage is reported as incomplete');
});

test('concurrent held-out calls never push the ceiling past $0.60', async () => {
  const store = await ready();
  const f = fakeChat({ input_tokens: 50000, output_tokens: 2000, total_tokens: 52000 });
  const all = Object.entries(HELDOUT).flatMap(([scenario, issues]) => issues.map((i) => ({ scenario, key: i.key, model: SONNET })));
  await Promise.all(all.slice(0, 30).map((job) => runEvalCall(job, deps(store, { env: HENV, chat: async () => { throw new Error('unknown'); } }))));
  const state = await heldoutState({ env: HENV, context: CONTEXT, store });
  assert.ok(state.cap.totalUsd <= 0.6 + 1e-9, String(state.cap.totalUsd));
  assert.equal(f.count(), 0);
});

test('development runs are unaffected by the held-out ceiling', async () => {
  const store = await ready();
  const res = await runEvalCall(job(5), deps(store, { env: HENV }));
  assert.equal(res.ok, true);
  const state = await heldoutState({ env: HENV, context: CONTEXT, store });
  assert.equal(state.cap.totalUsd, 0);
});

test('a held-out call refused by the rate limit is resumed later without paying twice', async () => {
  const store = await ready();
  const f = fakeChat();
  let t = 1_000_000;
  const now = () => t;
  const jobs = Object.entries(HELDOUT).flatMap(([scenario, issues]) => issues.map((i) => ({ scenario, key: i.key, model: SONNET }))).slice(0, 21);
  const first = [];
  for (const j of jobs) first.push(await runEvalCall(j, deps(store, { env: HENV, chat: f.chat, now })));
  assert.equal(first.filter((r) => r.ok).length, 20);
  assert.match(first.at(-1).reason, /Rate limit/);
  t += 120_000;
  const st = await heldoutState({ env: HENV, context: CONTEXT, store });
  const pending = Object.entries(st.issues).filter(([id, v]) => v === 'pending' && jobs.some((j) => `${j.scenario}/${j.key}` === id));
  assert.equal(pending.length, 1);
  const resumed = await runEvalCall(jobs.at(-1), deps(store, { env: HENV, chat: f.chat, now }));
  assert.equal(resumed.ok, true);
  assert.equal(f.count(), 21);
});

test('interrupted or ambiguous held-out attempts are never sent again on resume', async () => {
  const store = await ready();
  const f = fakeChat();
  const [a, b, c] = [0, 1, 2].map((i) => hjob(i));
  // a: the call threw, so billing is unknown. b: the function died after claiming, before saving anything.
  await runEvalCall(a, deps(store, { env: HENV, chat: async () => { throw new Error('socket hang up'); } }));
  const label = (j) => `heldout-p1:${SONNET}:${j.scenario}:${j.key}`;
  await store.set(`llm-eval-attempt:${label(b)}`, { at: 1 });
  const st = await heldoutState({ env: HENV, context: CONTEXT, store });
  const state = (j) => st.issues[`${j.scenario}/${j.key}`];
  assert.deepEqual([state(a), state(b), state(c)], ['failed', 'attempted, outcome not saved', 'pending']);
  // The resume button sends only pending issues; a direct request for the others is refused before any call.
  for (const j of [a, b]) assert.match((await runEvalCall(j, deps(store, { env: HENV, chat: f.chat }))).reason, /Already attempted/);
  assert.equal(f.count(), 0);
  // The thrown call keeps its full worst-case reservation charged on both ledgers.
  assert.ok(st.cap.totalUsd > 0.02, String(st.cap.totalUsd));
});
