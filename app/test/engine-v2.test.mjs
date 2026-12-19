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
