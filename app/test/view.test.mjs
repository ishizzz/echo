// Display model: regression tests for the two display defects found in the recorded demo, plus derived counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from '../src/view/model.js';
import { recordedAudit } from '../src/ai/recorded.js';
import { SCENARIOS } from '../src/eval/scenarios.js';

const view = (sc) => buildView(recordedAudit(sc).audit, SCENARIOS[sc]);
const find = (v, re) => v.findings.find((f) => re.test(f.text));

test('the supported latency claim shows the latency measurement, not a throughput quote', () => {
  const f = find(view('pipeline-cutover'), /latency is under 250/i);
  assert.equal(f.status, 'supported');
  assert.match(f.measurement.sentence, /p95 latency measured at 240 ms/);
  const ev = f.graph.find((g) => g.role === 'evidence');
  assert.match(ev.quote, /240 ms/);
  assert.doesNotMatch(ev.quote, /records per second/);
  assert.equal(ev.limitation, null, 'a throughput limitation is not shown as a limit on a latency claim');
  assert.match(ev.otherNote, /8,000 records per second/);
});

test('a disputed single-origin claim counts the disputing issue and never says "single source"', () => {
  const f = find(view('pipeline-cutover'), /schema validation/i);
  assert.equal(f.status, 'disputed');
  assert.match(f.sources, /disputed by EVAL-10/);
  assert.match(f.sources, /no test or measurement evidence/);
  assert.doesNotMatch(JSON.stringify(f), /Single source, nothing else mentions it/);
});

test('a lower test load reads as insufficient evidence, not a contradiction', () => {
  const f = find(view('pipeline-cutover'), /8,000 records per second/);
  assert.equal(f.status, 'unverified');
  assert.equal(f.comparison.insufficient, true);
  assert.match(f.comparison.reading, /insufficient evidence, not a contradiction/);
  assert.equal(f.comparison.unit, 'records/s');
});

test('without a recorded basis, no deciding sentence is shown or guessed', () => {
  const issues = [
    { id: '1', key: 'X-1', summary: 'Checkout capacity', description: 'Checkout handles at least 500 users.', issueType: 'Story', links: [] },
    { id: '2', key: 'X-2', summary: 'Checkout load tests', description: 'Checkout load test measured 600 users.\nCheckout soak test measured 700 users.', issueType: 'Test', links: [] },
  ];
  // An audit result shaped like the engine's, where the note does not name the measurement.
  const audit = {
    stats: { issues: 2 },
    claims: [
      {
        id: 'claim-X-1#0',
        text: 'Checkout handles at least 500 users.',
        status: 'supported',
        dimensions: { empirical: { level: 'high', note: 'Measured in X-2 with no failures reported.' } },
        provenance: [
          { id: 'X-1', role: 'origin', kind: 'Story', title: 'Checkout capacity', quote: 'Checkout handles at least 500 users.', note: 'Certainty: medium.' },
          { id: 'X-2', role: 'evidence', kind: 'Test', title: 'Checkout load tests', quote: 'Checkout load test measured 600 users.', note: 'Independent evidence.' },
        ],
      },
    ],
  };
  const f = buildView(audit, issues).findings[0];
  assert.equal(f.measurement.basis, 'unknown');
  assert.match(f.measurement.reason, /no deciding statement/);
  assert.equal(f.graph.find((g) => g.role === 'evidence').quote, null);
  assert.equal(f.comparison, null);
});

test('the deciding evidence, its issue and why it qualified come straight from the engine basis', () => {
  const sc = 'pipeline-cutover';
  const audit = recordedAudit(sc).audit;
  const claim = audit.claims.find((c) => /latency is under 250/i.test(c.text));
  const used = claim.basis.find((b) => b.decides);
  const f = buildView(audit, SCENARIOS[sc]).findings.find((x) => x.id === claim.id);
  assert.deepEqual(
    { key: f.measurement.key, sentence: f.measurement.sentence, reason: f.measurement.reason, value: f.measurement.value },
    { key: used.key, sentence: used.statement, reason: used.reason, value: used.value }
  );
  const node = f.graph.find((g) => g.role === 'evidence');
  assert.equal(node.reason, used.reason);
  assert.equal(node.measurementBasis, 'exact');
});

test('counts, order and relations come from the audit, not fixed values', () => {
  const sc = 'release-readiness';
  const audit = recordedAudit(sc).audit;
  const v = buildView(audit, SCENARIOS[sc]);
  assert.equal(v.overview.claims, audit.claims.length);
  assert.equal(v.overview.supported, audit.claims.filter((c) => c.status === 'supported').length);
  assert.equal(v.overview.attention + v.overview.supported, v.overview.claims);
  assert.deepEqual(v.findings.map((f) => f.priority), [...v.findings.map((f) => f.priority)].sort((a, b) => a - b));
  const escalated = find(v, /50,000 concurrent users/);
  assert.equal(escalated.confidence.escalated, true);
  for (const g of escalated.graph) for (const r of g.relations) assert.ok(['link', 'mention', 'inferred'].includes(r.kind));
  // A failure report is shown as the contradicting sentence the engine quoted.
  const contradicted = v.findings.find((f) => f.status === 'contradicted');
  assert.equal(contradicted.measurement.failure, true);
  assert.ok(contradicted.graph.find((g) => g.role === 'evidence').quote);
});

// Stage 4: the Larkspur investigate → act → re-audit loop, as the display model presents it.
test('Larkspur: readable reasons, a specific next step and a validation task, then Supported after the follow-up', async () => {
  const { demoAudit } = await import('../../scripts/demo-audit.mjs');
  const platform = (v) => v.findings.find((f) => /^Capacity: verified\. Platform scales/.test(f.text));
  const before = platform(demoAudit().view);
  assert.equal(before.label, 'Not verified');
  const lark6 = before.considered.find((c) => c.key === 'LARK-6');
  assert.match(lark6.reasonText, /^Its test report says the system in this claim was not part of the test: "The Larkspur application was not part of this test\."$/);
  assert.doesNotMatch(lark6.reasonText, /larkspur,|application,/);
  assert.match(lark6.reason, /was not part of the test/);
  const lark5 = before.graph.find((n) => n.key === 'LARK-5');
  assert.match(lark5.reasonText, /same system \(named in its test description\)/);
  assert.match(before.nextStep, /reaches at least 50,000 users.*LARK-5 only reached 30,000 users.*Re-audit/);
  assert.match(before.task.description, /Current evidence: LARK-5/);
  assert.match(before.task.summary, /^Validate: /);

  const after = platform(demoAudit({ followup: true }).view);
  assert.equal(after.label, 'Supported');
  assert.equal(after.measurement.key, 'LARK-31');
  assert.equal(after.task, null);
});

test('recorded demo keys are not linkable; live audits are', () => {
  assert.equal(recordedAudit('release-readiness').view.linkable, false);
  assert.equal(view('release-readiness').linkable, true);
});

// Stage 4 polish: display rules only; verdicts come from the engine unchanged.
test('Larkspur display: order, scoped wording, deciding vs earlier evidence and no implied links', async () => {
  const { demoAudit } = await import('../../scripts/demo-audit.mjs');
  const before = demoAudit().view;
  const order = before.findings.map((f) => f.status);
  const capacity = before.findings.findIndex((f) => /^Capacity: verified/.test(f.text));
  // Contradicted and disputed first, then the confident-but-unproven capacity claim, above plain unsupported ones.
  assert.deepEqual(order.slice(0, 2), ['contradicted', 'disputed']);
  assert.ok(before.findings[capacity].gap);
  assert.ok(before.findings.slice(capacity + 1).every((f) => !f.gap || f.status === 'supported'));
  assert.ok(capacity < order.indexOf('unsupported'));
  const f = before.findings[capacity];
  assert.equal(f.task.summary, 'Validate: Platform scales to 50,000 concurrent users');
  assert.equal(f.task.target, 'LARK-30');
  // p95/p99 describe latency, not a user count; the quote itself is unchanged.
  const lark5 = f.graph.find((n) => n.key === 'LARK-5');
  assert.doesNotMatch(lark5.reasonText, /p95|p99|statistic/);
  assert.match(lark5.quote, /p95 latency 410 ms/);

  const after = demoAudit({ followup: true }).view.findings.find((x) => /^Capacity: verified/.test(x.text));
  assert.equal(after.comparison.reading, 'Measured 55,000 users, meets the claimed threshold.');
  const ev = after.graph.filter((n) => n.role === 'evidence');
  assert.deepEqual(ev.filter((n) => n.measurementBasis === 'exact').map((n) => n.key), ['LARK-31']);
  assert.ok(ev.some((n) => n.key === 'LARK-5' && n.measurementBasis !== 'exact'));
  assert.match(after.nextStep, /^LARK-31 meets this claim as stated\. That covers this claim only, not release readiness/);
  assert.doesNotMatch(after.nextStep, /keep .* linked/i);
  assert.match(after.sources, /earliest grouped claim/);
});
