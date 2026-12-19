// Engine v2: adversarial regression tests. Every fixture uses the rule extractor, so no model is involved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditIssues } from '../src/engine-v2/index.js';
import { auditIssues as v1 } from '../src/engine/index.js';

let n = 0;
const issue = (key, summary, description, extra = {}) => ({ id: String((n += 1)), key, summary, description, issueType: 'Task', links: [], ...extra });
const claimOf = (issues, re) => auditIssues(issues).claims.find((c) => re.test(c.text));

test('evidence is found project-wide without a Jira link, and the verdict names its exact basis', () => {
  const c = claimOf(
    [
      issue('TX-1', 'Tax service', 'Tax calculation averages under 150 ms per request.'),
      issue('TX-2', 'Tax latency in production', 'Tax calculation average latency measured at 112 ms.'),
    ],
    /tax calculation/i
  );
  assert.equal(c.status, 'supported');
  const used = c.basis.find((b) => b.decides);
  assert.equal(used.key, 'TX-2');
  assert.equal(used.statement, 'Tax calculation average latency measured at 112 ms.');
  assert.match(used.reason, /same unit \(ms\)/);
  assert.equal(c.provenance.find((p) => p.role === 'evidence').quote, used.statement);
});

test('an unrelated measurement in the same unit is not evidence', () => {
  const c = claimOf(
    [issue('UM-1', 'Checkout API', 'Checkout API p95 latency is under 200 ms.'), issue('UM-2', 'Search load test', 'Search API p95 latency measured at 150 ms.')],
    /checkout/i
  );
  assert.notEqual(c.status, 'supported');
  assert.equal(c.basis.length, 0);
});

test('a citation cannot override an explicit statistic mismatch', () => {
  const c = claimOf(
    [
      issue('MC-1', 'Login latency', 'Login p95 latency is under 200 ms.'),
      issue('MC-2', 'Login benchmark', 'Per MC-1, login p50 latency measured at 120 ms.', { links: [{ key: 'MC-1' }] }),
    ],
    /login p95/i
  );
  assert.notEqual(c.status, 'supported');
  assert.ok(!c.basis.some((b) => b.decides));
});

test('a different denominator is a different metric, even with the same words and unit', () => {
  const c = claimOf(
    [
      issue('DN-1', 'Stability', 'Crash-free session rate is at least 99.5%.'),
      issue('DN-2', 'Crash dashboard', 'Crash-free users measured at 99.7% over the last 7 days.'),
    ],
    /crash-free session/i
  );
  assert.notEqual(c.status, 'supported');
});

test('evidence from another scope leaves the claim unverified, never supported', () => {
  const c = claimOf(
    [
      issue('SC-1', 'Inference latency', 'Inference p99 latency is under 80 ms in production.'),
      issue('SC-2', 'Inference benchmark', 'Inference p99 latency measured at 60 ms in staging.'),
    ],
    /inference p99/i
  );
  assert.equal(c.status, 'unverified');
  assert.match(c.dimensions.empirical.note, /staging/);
});

test('mixed results: a relevant failure contradicts even when another run passed', () => {
  const c = claimOf(
    [
      issue('MX-1', 'SSO', 'SSO login works with Okta and Azure AD.'),
      issue('MX-2', 'SSO IdP compatibility run', 'Okta SSO login checks: 30 of 30 passed.\nAzure AD SSO login checks: 0 of 12 passed, assertion signature rejected.'),
    ],
    /sso login works/i
  );
  assert.equal(c.status, 'contradicted');
  assert.match(c.basis.find((b) => b.decides).statement, /0 of 12/);
});

test('an unrelated failure in the same evidence issue does not contaminate the verdict', () => {
  const c = claimOf(
    [
      issue('CT-1', 'Ingest latency', 'Ingest p95 latency is under 250 ms.'),
      issue('CT-2', 'Soak results', 'Ingest p95 latency measured at 240 ms.\nBilling export crashed during the run.\nOne flaky connector test failed once and passed on retry.'),
    ],
    /ingest p95/i
  );
  assert.equal(c.status, 'supported');
});

test('a "verified" restatement that cites the claim is not a measurement', () => {
  const issues = [
    issue('VR-1', 'Startup', 'Cold start is probably around 1800 ms on mid-range Android.'),
    issue('VR-2', 'Release notes', 'Startup: cold start verified at 1,800 ms (see VR-1).'),
    issue('VR-3', 'Cold start benchmark', 'Cold start p95 measured at 2,900 ms on a mid-range Android device.'),
  ];
  const c = claimOf(issues, /cold start/i);
  assert.equal(c.status, 'contradicted');
  assert.equal(c.basis.find((b) => b.decides).key, 'VR-3');
  assert.ok(c.provenance.some((p) => p.id === 'VR-2' && p.role !== 'evidence'));
});

test('an observed rate below an "at least" claim contradicts; a lower capacity test does not', () => {
  const rate = claimOf(
    [issue('RT-1', 'OTA rollout', 'OTA success rate is at least 98% per wave.'), issue('RT-2', 'Wave 3 results', 'OTA success rate measured at 91% in wave 3.')],
    /ota success/i
  );
  assert.equal(rate.status, 'contradicted');
  const capacity = claimOf(
    [issue('CP-1', 'Ingest capacity', 'Ingest handles at least 8,000 rps.'), issue('CP-2', 'Ingest load test', 'Ingest load test measured 6,500 rps sustained.')],
    /ingest handles/i
  );
  assert.equal(capacity.status, 'unverified');
  assert.match(capacity.dimensions.empirical.note, /Not a contradiction/);
});

test('negative claims need a test of the negative proposition, not a generic pass', () => {
  const claim = issue('NG-1', 'Export logging', 'Export logs do not contain card numbers, verified.');
  const generic = claimOf([claim, issue('NG-2', 'Export regression', 'Export service regression suite: 120 of 120 checks passed.')], /card numbers/i);
  assert.ok(generic, 'a negative claim is audited, not dropped');
  assert.equal(generic.negative, true);
  assert.notEqual(generic.status, 'supported');

  const specific = claimOf([claim, issue('NG-3', 'Card data audit', 'Card number log scan: 50 of 50 checks passed, export logs contain no card numbers.')], /card numbers/i);
  assert.equal(specific.status, 'supported');
  assert.match(specific.basis[0].reason, /tests the negative claim directly/);

  const failing = claimOf([claim, issue('NG-4', 'Card data audit', 'Card number log scan: 3 of 50 checks passed, export logs contain card numbers.')], /card numbers/i);
  assert.notEqual(failing.status, 'supported');
});

test('a negative statement next to the affirmed claim is still a dispute, as in v1', () => {
  const c = claimOf(
    [issue('DS-1', 'Fuzzy search', 'Fuzzy matching supports German queries.'), issue('DS-2', 'Review', 'Fuzzy matching does not support German queries.')],
    /fuzzy/i
  );
  assert.equal(c.status, 'disputed');
});

test('a disputed claim counts its disputing issue and never calls itself a single source', () => {
  const c = claimOf(
    [issue('DS-1', 'Fuzzy search', 'Fuzzy matching supports German queries.'), issue('DS-2', 'Review', 'Fuzzy matching does not support German queries.')],
    /fuzzy/i
  );
  assert.match(c.dimensions.independence.note, /disputed by 1 issue/);
  assert.doesNotMatch(c.dimensions.independence.note, /Single source/);
});

test('v1 is untouched: the same input still gives the v1 result shape without a basis', () => {
  const issues = [issue('TX-1', 'Tax service', 'Tax calculation averages under 150 ms per request.')];
  const a = v1(issues);
  assert.equal(a.engine, undefined);
  assert.equal(a.claims[0].basis, undefined);
  assert.equal(auditIssues(issues).engine, 'engine-v2');
});

test('the context of an estimate is not the scope of the claim', () => {
  const c = claimOf(
    [
      issue('EC-1', 'Capacity estimate', 'Estimate from single-node benchmarks: the cluster handles at least 50,000 concurrent users.'),
      issue('EC-2', 'Cluster load test', 'Cluster load test in the test environment measured 30,000 concurrent users.'),
    ],
    /50,000/
  );
  assert.equal(c.status, 'unverified');
  const used = c.basis.find((b) => b.decides);
  assert.equal(used.key, 'EC-2');
  assert.equal(used.value, 30000);
  assert.doesNotMatch(c.dimensions.empirical.note, /single node/);
  assert.match(c.dimensions.empirical.note, /Not a contradiction/);
});

test('a repeat that mentions the method does not narrow the scope of the claim', () => {
  const c = claimOf(
    [
      issue('ER-1', 'Capacity', 'The cluster handles at least 50,000 concurrent users.'),
      issue('ER-2', 'Notes', 'Per single-node benchmarks, the cluster handles 50,000 concurrent users (see ER-1).'),
      issue('ER-3', 'Cluster load test', 'Cluster load test in the test environment measured 60,000 concurrent users.'),
    ],
    /50,000/
  );
  assert.equal(c.status, 'supported');
  assert.equal(c.basis.find((b) => b.decides).key, 'ER-3');
});

test('a scope the claim itself states is still enforced, even when its source is another scope', () => {
  const c = claimOf(
    [
      issue('PS-1', 'Checkout capacity', 'Based on staging load tests, checkout handles at least 5,000 users in production.'),
      issue('PS-2', 'Checkout load test', 'Checkout load test measured 6,000 users in staging.'),
    ],
    /checkout handles/i
  );
  assert.equal(c.status, 'unverified');
  assert.match(c.dimensions.empirical.note, /staging, but the claim is about production/);
});

// Error rates and other metric names: a measurement, not a failed test.
const CAPACITY = 'The cluster handles at least 50,000 concurrent users.';
const loadTest = (capacityClaim, result, re = /50,000/) => claimOf([issue('LT-1', 'Capacity', capacityClaim), issue('LT-2', 'Cluster load test results', result)], re);

test('a passing capacity test that reports a low error rate supports the claim', () => {
  const c = loadTest(CAPACITY, 'Cluster load test passed: 60,000 concurrent users with error rate 0.1%.');
  assert.equal(c.status, 'supported');
  assert.equal(c.basis.find((b) => b.decides).value, 60000);
});

test('duration and error rate in a capacity result do not turn it into a failure', () => {
  const c = loadTest(CAPACITY, 'Cluster load test in the test environment: 60,000 concurrent users sustained for 30 minutes, error rate 0.1%.');
  assert.equal(c.status, 'supported');
});

test('an error rate with no threshold or outcome is a measurement with no outcome, not a pass', () => {
  const c = loadTest(CAPACITY, 'Cluster load test in the test environment: 60,000 concurrent users sustained for 30 minutes, error rate 0.1%.');
  assert.equal(c.basis.find((b) => b.decides).outcome, null);
});

test('an explicitly exceeded error-rate threshold is a failure, even in a run reported as passed', () => {
  const errorClaim = 'Checkout error rate stays below 1% at peak load.';
  const failed = loadTest(errorClaim, 'Checkout load test: error rate 2.4% at peak load, above the 1% threshold.', /error rate/);
  assert.equal(failed.status, 'contradicted');
  const passedButBreached = loadTest(CAPACITY, 'Cluster load test passed at 60,000 concurrent users, but the error rate of 2.4% exceeded the 1% threshold.');
  assert.equal(passedButBreached.status, 'unverified');
  assert.match(passedButBreached.dimensions.empirical.note, /breached an acceptance limit/);
  const held = loadTest(CAPACITY, 'Cluster load test: 60,000 concurrent users, error rate 0.4%, did not exceed the 1% threshold.');
  assert.equal(held.status, 'supported');
});

test('measurements in one report keep their own outcomes', () => {
  const report = 'Checkout load test: p95 latency 180 ms, throughput 6,000 rps, error rate 0.2%.';
  assert.equal(loadTest('Checkout p95 latency is under 200 ms.', report, /latency/).status, 'supported');
  assert.equal(loadTest('Checkout throughput is at least 5,000 rps.', report, /throughput/).status, 'supported');
  // A breach on the error rate does not contradict the latency claim, and does not let the run verify it either.
  const breached = loadTest('Checkout p95 latency is under 200 ms.', 'Checkout load test: p95 latency 180 ms, error rate 2.4%, above the 1% threshold.', /latency/);
  assert.equal(breached.status, 'unverified');
});

test('genuine failures remain failures', () => {
  assert.equal(loadTest(CAPACITY, 'Cluster load test failed at 42,000 concurrent users: 12% of requests returned errors.').status, 'contradicted');
  assert.equal(loadTest(CAPACITY, 'Cluster load test at 60,000 concurrent users: 37 errors during the run.').status, 'contradicted');
  assert.equal(loadTest(CAPACITY, 'Cluster load test failed: error rate 12% at 60,000 concurrent users.').status, 'contradicted');
});

// Which system a measurement is about: the unit phrase is not a subject.
const PLATFORM = 'The platform supports at least 50,000 concurrent users.';
const withEvidence = (...evidence) => claimOf([issue('PC-1', 'Platform capacity', PLATFORM), ...evidence], /50,000/);

test('a marketing website tested at 80,000 users is not evidence for platform capacity', () => {
  const c = withEvidence(
    issue('MK-1', 'Marketing site launch-day load test', 'Marketing site (static pages on the CDN) load test before the announcement.\nPeak load: 80,000 concurrent users. p95 latency 95 ms.')
  );
  assert.notEqual(c.status, 'supported');
  assert.match(c.considered.find((x) => x.key === 'MK-1').reason, /test of something else.*Marketing site/);
});

test('a platform test whose measured sentence omits the subject is attributed from its test description', () => {
  const c = withEvidence(issue('PT-1', 'Load test results LT-7', 'Platform load test LT-7 on the perf environment, 12 nodes, 45 minutes.\nPeak load: 60,000 concurrent users. Error rate 0.2%.'));
  assert.equal(c.status, 'supported');
  assert.match(c.basis.find((b) => b.decides).reason, /platform.*from the test description/);
});

test('an issue that tests several systems does not attribute an unlabeled measurement to any of them', () => {
  const c = withEvidence(issue('MS-1', 'Load tests: platform and search', 'Platform and search load tests ran together on staging.\nPeak load: 60,000 concurrent users.'));
  assert.notEqual(c.status, 'supported');
  assert.match(c.considered.find((x) => x.key === 'MS-1').reason, /unclear which system/);
});

test('a measurement that names its own subject is attributed to it, not to the issue title', () => {
  const c = withEvidence(issue('OT-1', 'Platform performance review', 'Search service load test results.\nSearch service peak load: 60,000 concurrent users.'));
  assert.notEqual(c.status, 'supported');
  assert.match(c.considered.find((x) => x.key === 'OT-1').reason, /different subject/);
});

test('an explicit exclusion overrides any inferred match', () => {
  const c = withEvidence(
    issue('EX-1', 'Platform launch load test', 'Load test of the launch traffic path.\nPeak load: 80,000 concurrent users.\nThe application platform was not part of this test.')
  );
  assert.notEqual(c.status, 'supported');
  assert.match(c.considered.find((x) => x.key === 'EX-1').reason, /was not part of the test/);
});

test('an explicit Jira link does not make an unrelated measurement evidence', () => {
  const c = withEvidence(
    issue('LK-1', 'Marketing site load test', 'Marketing site load test on the CDN.\nPeak load: 80,000 concurrent users.', { links: [{ type: 'Relates', direction: 'outward', key: 'PC-1' }] })
  );
  assert.notEqual(c.status, 'supported');
});

test('genuine platform evidence stays supported, including next to an irrelevant test', () => {
  const c = withEvidence(
    issue('MK-2', 'Marketing site load test', 'Marketing site load test on the CDN.\nPeak load: 80,000 concurrent users.'),
    issue('PT-2', 'Platform load test results', 'Platform load test on a 12-node cluster: 55,000 concurrent users held for 45 minutes, error rate 0.3%.')
  );
  assert.equal(c.status, 'supported');
  assert.equal(c.basis.find((b) => b.decides).key, 'PT-2');
});

test('Larkspur Release 2.4: not verified at 30,000 users, supported after the 55,000-user validation run', async () => {
  const { demoAudit } = await import('../../scripts/demo-audit.mjs');
  const find = (r) => r.audit.claims.find((x) => /Platform scales to 50,000/.test(x.text));
  const before = find(demoAudit());
  assert.equal(before.status, 'unverified');
  assert.equal(before.basis.find((b) => b.decides).value, 30000);
  assert.match(before.considered.find((x) => x.key === 'LARK-6').reason, /not part of the test/);
  const after = find(demoAudit({ followup: true }));
  assert.equal(after.status, 'supported');
  assert.equal(after.basis.find((b) => b.decides).key, 'LARK-31');
  assert.equal(after.basis.find((b) => b.decides).value, 55000);
});
