import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditIssues } from '../src/engine/index.js';
import { similarity } from '../src/engine/match.js';
import { certainty, cleanForDisplay, isFailure, quantities, sentences, tokens } from '../src/engine/text.js';
import { loadIssues } from './fixtures/sampleIssues.mjs';

const issue = (key, summary, description = '', extra = {}) => ({
  id: key,
  key,
  summary,
  description,
  issueType: 'Task',
  created: `2026-11-01T09:0${key.split('-')[1]}:00.000Z`,
  links: [],
  ...extra,
});

test('sentences skip disclaimers and join short fragments within a line only', () => {
  assert.deepEqual(sentences('Capacity: verified. Platform scales to 50k users.\nSynthetic sample. Ignore me.'), [
    'Capacity: verified. Platform scales to 50k users.',
  ]);
  assert.deepEqual(sentences('Error rate 0.0%.\nRuns above 30k users were not executed.'), [
    'Error rate 0.0%.',
    'Runs above 30k users were not executed.',
  ]);
});

test('quantities need a unit and understand k and commas', () => {
  const q = (t) => quantities(t).map(({ value, unit }) => [value, unit]);
  assert.deepEqual(q('handles roughly 50k concurrent users'), [[50000, 'users']]);
  assert.deepEqual(q('Peak 30,000 users, p95 latency 420 ms, error rate 0.0%'), [
    [30000, 'users'],
    [420, 'ms'],
    [0, 'percent'],
  ]);
  assert.deepEqual(q('Release 2.4 on build 1,204,331'), []);
});

test('certainty reads hedges and absolutes', () => {
  assert.equal(certainty('should handle roughly 50k users').level, 'low');
  assert.equal(certainty('Platform supports 50k users').level, 'medium');
  assert.equal(certainty('Capacity: verified.').level, 'high');
});

test('isFailure ignores zero counts', () => {
  assert.equal(isFailure('Error rate 0.0%.'), false);
  assert.equal(isFailure('Found 12 records with mismatches.'), true);
  assert.equal(isFailure('All checks passed.'), false);
});

test('tokens map synonyms and drop issue keys', () => {
  assert.deepEqual([...tokens('SSO login for ECHO-7 providers')], ['auth', 'provider']);
  assert.ok(similarity(tokens('zero data loss'), tokens('amount mismatches found')) > 0);
});

test('cleanForDisplay removes citation clutter', () => {
  assert.equal(cleanForDisplay('Scales to 50k users (see ECHO-3 and ECHO-4).'), 'Scales to 50k users.');
  assert.equal(cleanForDisplay('Load testing: done, see ECHO-5.'), 'Load testing: done.');
});

test('sample audit: finds the four claims with the right verdicts', () => {
  const audit = auditIssues(loadIssues());
  assert.equal(audit.isMock, false);
  const byStatus = Object.fromEntries(audit.claims.map((c) => [c.text, c.status]));
  assert.deepEqual(byStatus, {
    'Migration complete. All payment records reconciled without discrepancies.': 'contradicted',
    'Capacity: verified. Platform scales to 50,000 concurrent users.': 'unverified',
    'Load testing: done.': 'supported',
    'SSO login works with all supported identity providers.': 'supported',
  });
  // The epic is context, not a claim.
  assert.ok(audit.claims.every((c) => c.provenance.every((p) => p.id !== 'ECHO-1')));
});

test('sample audit: capacity claim traces back to one estimate', () => {
  const claim = auditIssues(loadIssues()).claims.find((c) => c.status === 'unverified');
  assert.deepEqual(
    claim.provenance.map((p) => [p.id, p.role]),
    [
      ['ECHO-2', 'origin'],
      ['ECHO-3', 'strengthens'],
      ['ECHO-4', 'repeats'],
      ['ECHO-6', 'strengthens'],
      ['ECHO-5', 'evidence'],
    ]
  );
  assert.equal(claim.dimensions.independence.level, 'low');
  assert.equal(claim.dimensions.empirical.level, 'partial');
  assert.match(claim.dimensions.empirical.note, /30,000 users, 60% of the claimed 50,000/);
  assert.match(claim.dimensions.certainty.note, /Rose from .* in ECHO-2 to "verified" in ECHO-6/);
});

test('sample audit: SSO evidence covers the full provider list, which is context not a claim', () => {
  const claims = auditIssues(loadIssues()).claims;
  assert.ok(claims.every((c) => !/Supported identity providers for Release/.test(c.text)));
  const sso = claims.find((c) => c.text.startsWith('SSO login'));
  const evidence = sso.provenance.find((p) => p.role === 'evidence');
  assert.equal(evidence.id, 'ECHO-8');
  assert.match(evidence.quote, /Okta, Azure AD and Google, all three providers/);
});

test('sample audit: reconciliation claim is contradicted by the mismatch report', () => {
  const claim = auditIssues(loadIssues()).claims.find((c) => c.status === 'contradicted');
  assert.equal(claim.text, 'Migration complete. All payment records reconciled without discrepancies.');
  assert.deepEqual(claim.provenance.map((p) => [p.id, p.role]), [['ECHO-9', 'origin'], ['ECHO-10', 'evidence']]);
  assert.match(claim.verdict, /12 payment records with amount mismatches/);
});

test('claims with no evidence are unsupported', () => {
  const audit = auditIssues([issue('XX-1', 'API handles 2,000 rps'), issue('XX-2', 'Docs', 'The API handles 2k rps, see XX-1.')]);
  assert.equal(audit.claims.length, 1);
  assert.equal(audit.claims[0].status, 'unsupported');
  assert.equal(audit.claims[0].dimensions.independence.level, 'low');
});

test('a measurement at or above the claim supports it', () => {
  const audit = auditIssues([
    issue('XX-1', 'API handles 2,000 rps'),
    issue('XX-2', 'Benchmark results', 'Peak throughput measured at 2,500 rps for the API.'),
  ]);
  assert.equal(audit.claims[0].status, 'supported');
});

test('evidence that never measures the claimed unit leaves it unverified', () => {
  const audit = auditIssues([
    issue('XX-1', 'API handles 2,000 rps'),
    issue('XX-2', 'API benchmark results', 'API p95 latency measured at 180 ms for XX-1.'),
  ]);
  assert.equal(audit.claims[0].status, 'unverified');
  assert.match(audit.claims[0].dimensions.empirical.note, /no evidence measures rps/);
});

test('handles empty input and issues with missing fields', () => {
  assert.deepEqual(auditIssues([]).claims, []);
  const audit = auditIssues([{ key: 'XX-1' }, { key: 'XX-2', summary: 'Supports 10k users', description: '', links: [] }]);
  assert.equal(audit.stats.issues, 2);
  assert.equal(audit.claims[0].status, 'unsupported');
});
