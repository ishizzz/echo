// Hybrid post-processing: numbers from the quote, sentence context, conservative merging,
// self-reported outcomes and the commentary gate. No model calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hybridize, isCommentary, normalizeQuantities } from '../src/llm/hybrid.js';

const issue = (description, over = {}) => ({ key: 'XX-1', summary: 'Work item', description, issueType: 'Story', created: 'x', links: [], ...over });
let n = 0;
const claim = (text, kind = 'assertion', over = {}) => ({
  id: `XX-1#llm${(n += 1)}`,
  issueKey: 'XX-1',
  field: 'description',
  text,
  kind,
  polarity: 'affirmed',
  quantities: [],
  certainty: { level: 'high', cue: null },
  outcome: null,
  refs: [],
  extractor: 'test',
  ...over,
});
const q = (value, unit, text, bound = null, strict = false) => ({ value, unit, bound, strict, text });
const nums = (qs) => qs.map((x) => [x.value, x.unit, x.bound, x.strict]);

test('numbers come from the quote: percentages, abbreviations, ranges, written numbers, explicit operators', () => {
  const cases = [
    ['Schema validation rejects 100% of malformed records.', [], [[100, 'percent', null, false]]],
    ['Pipeline v3 is proven to handle 8k records per second.', [], [[8000, 'records', null, false]]],
    ['p95 latency stays under 300 ms.', [], [[300, 'ms', 'max', true]]],
    ['Ingest sustains at least 5,000 records per second.', [], [[5000, 'records', 'min', false]]],
    ['p95 latency was 200-300 ms during the soak.', [], [[300, 'ms', null, false], [200, 'ms', null, false]]],
    ['We expect about eight thousand records per second.', [q(8000, 'records', 'eight thousand')], [[8000, 'records', null, false]]],
    ['Backfill produced 312 duplicate records.', [q(312, 'records', '312')], [[312, 'records', null, false]]],
  ];
  for (const [text, model, want] of cases) assert.deepEqual(nums(normalizeQuantities({ text }, model).quantities), want, text);
});

test('model numbers that are not in the quote, or do not match it, are dropped', () => {
  const text = 'Ingest handles 8,000 records per second.';
  const r = normalizeQuantities({ text }, [q(9000, 'records', '9,000'), q(8000, 'users', '8,000'), q(5, 'ms', 'five')]);
  assert.deepEqual(nums(r.quantities), [[8000, 'records', null, false]]);
  assert.equal(r.notes.length, 3);
});

test('numbers elsewhere in the issue are never attached to a claim', () => {
  const desc = 'Ingest handles 8,000 records per second.\nThe cluster has 12 nodes and 400 users.';
  const { claims } = hybridize([claim('Ingest handles 8,000 records per second.')], issue(desc));
  assert.deepEqual(nums(claims[0].quantities), [[8000, 'records', null, false]]);
});

test('non-numeric claims survive the commentary gate: SSO, migration, security, negative and categorical', () => {
  const texts = [
    'SSO login works for all three identity providers.',
    'Migration complete.',
    'All endpoints must use TLS 1.2 or later.',
    'Customer data is encrypted at rest.',
    'The service does not support IPv6.',
    'Supported identity providers for Release 2.4: Okta, Azure AD and Google.',
  ];
  const { claims } = hybridize(texts.map((t) => claim(t)), issue(texts.join('\n')));
  assert.deepEqual(claims.map((c) => c.text), texts);
});

test('clearly non-propositional commentary is dropped', () => {
  for (const t of ['This is an extrapolation.', 'This is just a rough estimate.', 'Thanks!']) assert.equal(isCommentary(t), true, t);
  for (const t of ['This is not supported in production.', 'This estimate assumes 8 nodes and was never load tested.']) assert.equal(isCommentary(t), false, t);
  const { claims } = hybridize([claim('This is an extrapolation.')], issue('This is an extrapolation.'));
  assert.equal(claims.length, 0);
});

test('the quote is kept and the containing sentence is added as context', () => {
  const desc = 'Capacity: verified. Platform scales to 50,000 concurrent users.';
  const a = claim('Capacity: verified.');
  const b = claim('Platform scales to 50,000 concurrent users.');
  const { claims } = hybridize([a, b], issue(desc));
  assert.equal(claims.length, 1);
  assert.equal(claims[0].text, b.text);
  assert.equal(claims[0].context, desc);
  assert.deepEqual(claims[0].mergedQuotes, ['Capacity: verified.']);
});

test('distinct statements in one sentence are not merged', () => {
  // Different kinds: a short claim next to a measurement stays separate.
  const desc = 'Migration complete. Reconciliation measured 12 mismatched records.';
  const { claims } = hybridize([claim('Migration complete.'), claim('Reconciliation measured 12 mismatched records.', 'measurement', { outcome: 'fail' })], issue(desc));
  assert.deepEqual(claims.map((c) => c.kind), ['assertion', 'measurement']);
  // A one-word heading merges into the statement right after it.
  const d2 = 'Done. Latency is 240 ms and error rate is 0.1%.';
  const { claims: c2 } = hybridize([claim('Latency is 240 ms and error rate is 0.1%.'), claim('Done.')], issue(d2));
  assert.equal(c2.length, 1);
  // Two headings in a row do not merge into each other.
  const d4 = 'Load testing: done. Capacity: verified. Platform scales to 50,000 concurrent users.';
  const { claims: c4 } = hybridize([claim('Load testing: done.'), claim('Capacity: verified.'), claim('Platform scales to 50,000 concurrent users.')], issue(d4));
  assert.deepEqual(c4.map((c) => c.text), ['Load testing: done.', 'Platform scales to 50,000 concurrent users.']);
  const d3 = 'Login works. Logout works too.';
  const { claims: c3 } = hybridize([claim('Login works.'), claim('Logout works too.')], issue(d3));
  assert.equal(c3.length, 2, 'two full statements are never merged');
});

test('self-reported success becomes a claim; observed results in a Story stay evidence', () => {
  const desc = 'All payment records reconciled without discrepancies.\nIngest p95 latency measured at 240 ms.';
  const { claims } = hybridize(
    [
      claim('All payment records reconciled without discrepancies.', 'measurement', { outcome: 'pass' }),
      claim('Ingest p95 latency measured at 240 ms.', 'measurement', { quantities: [q(240, 'ms', '240')] }),
    ],
    issue(desc)
  );
  assert.deepEqual(claims.map((c) => [c.kind, c.evidenceQuality]), [['assertion', 'self-reported'], ['measurement', 'observed']]);
});

test('issue type is a signal, not a rule: a Bug report keeps its results, a Test ticket keeps its assertions', () => {
  const bug = issue('All 214 checks passed after the fix.', { issueType: 'Bug' });
  const r1 = hybridize([claim('All 214 checks passed after the fix.', 'measurement', { outcome: 'pass' })], bug);
  assert.deepEqual([r1.claims[0].kind, r1.claims[0].evidenceQuality], ['measurement', 'reported']);
  const testTicket = issue('Platform scales to 50,000 concurrent users.', { issueType: 'Test', summary: 'Load test plan' });
  const r2 = hybridize([claim('Platform scales to 50,000 concurrent users.')], testTicket);
  assert.equal(r2.claims[0].kind, 'assertion');
});

test('ambiguous evidence keeps its kind and is marked, not reclassified', () => {
  const r = hybridize([claim('Latency is 240 ms.', 'measurement', { quantities: [q(240, 'ms', '240')] })], issue('Latency is 240 ms.'));
  assert.deepEqual([r.claims[0].kind, r.claims[0].evidenceQuality], ['measurement', 'ambiguous']);
  const fail = hybridize([claim('The migration failed for 3 tenants.', 'measurement', { outcome: 'fail' })], issue('The migration failed for 3 tenants.'));
  assert.equal(fail.claims[0].kind, 'measurement', 'self-reported failures stay negative evidence');
});
