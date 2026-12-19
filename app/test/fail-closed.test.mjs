// Production and fresh installations must never reach the paid model, whatever is in storage or the event.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveGate, processEvent, startAudit } from '../src/ai/audit.js';
import { gate, runEvalCall } from '../src/eval/runner.js';
import { paidCall } from '../src/eval/paid.js';

const PROD = { accountId: 'judge-1', installContext: 'install-prod', environmentType: 'PRODUCTION' };
const DEV_VARS = { ECHO_LLM_EVAL: 'on', ECHO_LLM_EVAL_ACCOUNT: 'acc-1', ECHO_LLM_EVAL_INSTALL: 'install-1', ECHO_LLM_LIVE: 'on', ECHO_LLM_LIVE_PROJECTS: '100' };
const issue = { id: '1001', key: 'APP-1', summary: 'Checkout handles 5,000 users', description: 'Stated in planning.', issueType: 'Story' };

function store() {
  const data = new Map();
  return { data, get: async (k) => structuredClone(data.get(k)), set: async (k, v) => void data.set(k, structuredClone(v)), delete: async (k) => data.delete(k) };
}
function chat() {
  let n = 0;
  return { chat: async () => (n += 1, { choices: [] }), count: () => n };
}
const queue = () => ({ events: [], push: async function (b) { this.events.push(...b); } });

test('with no variables, as in production, every paid path refuses before a call', async () => {
  const s = store();
  const c = chat();
  const q = queue();
  assert.equal(gate({}, PROD).ok, false);
  assert.equal(liveGate({}, PROD, '100').ok, false);
  assert.equal((await startAudit({ projectId: '100', issues: [issue], store: s, env: {}, context: PROD, queue: q })).ok, false);
  assert.equal(q.events.length, 0);
  assert.equal((await runEvalCall({ scenario: 'pipeline-cutover', key: 'EVAL-1' }, { env: {}, context: PROD, chat: c.chat, store: s, log: () => {} })).ok, false);
  assert.equal(c.count(), 0);
  assert.equal(s.data.size, 0);
});

test('a forged job event on a fresh installation makes no call', async () => {
  const s = store();
  const c = chat();
  await s.set('ai-job:j1', { jobId: 'j1', projectId: '100', accountId: 'acc-1', total: 1, status: 'running' });
  await s.set('ai-job:j1:s:0', issue);
  await processEvent({ jobId: 'j1', n: 0 }, { store: s, env: {}, context: { installContext: 'install-prod' }, chat: c.chat });
  await processEvent({ jobId: 'j1', n: 0 }, { store: s, env: DEV_VARS, context: { installContext: 'install-prod' }, chat: c.chat });
  assert.equal(c.count(), 0);
  assert.equal((await s.get('ai-job:j1:r:0')).status, 'rules');
});

test('development variables copied into production still do not open the gate', () => {
  assert.equal(liveGate(DEV_VARS, PROD, '100').ok, false);
  assert.equal(liveGate(DEV_VARS, { ...PROD, accountId: 'acc-1' }, '100').ok, false);
  assert.equal(liveGate(DEV_VARS, { ...PROD, accountId: 'acc-1', installContext: 'install-1' }, '100').ok, false);
});

test('a paid call without an initialized ledger refuses, even if a gate were bypassed', async () => {
  const c = chat();
  const r = await paidCall({ issue, model: 'claude-sonnet-5-5', label: 't', attemptKey: 'a', store: store(), env: {}, chat: c.chat }).catch((e) => ({ refused: e.message }));
  assert.ok(r.refused);
  assert.equal(c.count(), 0);
});

test('a missing or unknown environment type is refused, even with every developer variable set', async () => {
  const { withRuntimeEnvironment } = await import('../src/eval/environment.js');
  const dev = { accountId: 'acc-1', installContext: 'install-1' };
  assert.equal(gate(DEV_VARS, { ...dev, environmentType: 'DEVELOPMENT' }).ok, true);
  for (const environmentType of [undefined, null, '', 'development', 'STAGING', 'PRODUCTION', 'UNKNOWN']) {
    assert.equal(gate(DEV_VARS, { ...dev, environmentType }).ok, false, `environmentType ${environmentType}`);
    assert.equal(liveGate(DEV_VARS, { ...dev, environmentType }, '100').ok, false);
  }
  // The type comes from the Forge runtime, never from the request. Outside Forge it is unavailable (null),
  // so a request claiming DEVELOPMENT is still refused, and nothing reaches the queue or the model.
  const forged = withRuntimeEnvironment({ ...dev, environmentType: 'DEVELOPMENT' });
  assert.equal(forged.environmentType, null);
  assert.equal(gate(DEV_VARS, forged).ok, false);
  const q = queue();
  const c = chat();
  const s = store();
  assert.equal((await startAudit({ projectId: '100', issues: [issue], store: s, env: DEV_VARS, context: forged, queue: q })).ok, false);
  assert.equal(q.events.length, 0);
  assert.equal(c.count(), 0);
});
