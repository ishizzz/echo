import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditIssues } from '../src/engine/index.js';
import { similarity } from '../src/engine/match.js';
import { extractClaims, validateClaim } from '../src/engine/claim.js';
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

// Regression tests for the review findings. Each builds its own issues, independent of the sample.

test('quantities read comparison words and lower-is-better units', () => {
  const b = (t) => quantities(t).map(({ value, unit, bound }) => [value, unit, bound]);
  assert.deepEqual(b('p95 latency under 200 ms'), [[200, 'ms', 'max']]);
  assert.deepEqual(b('p95 latency is 200 ms'), [[200, 'ms', 'max']]);
  assert.deepEqual(b('supports 50k users'), [[50000, 'users', 'min']]);
  assert.deepEqual(b('handles up to 2,000 users'), [[2000, 'users', 'max']]);
  assert.deepEqual(b('error rate below 2%'), [[2, 'percent', 'max']]);
  assert.deepEqual(b('uptime of 99.9%'), [[99.9, 'percent', 'min']]);
});

test('a latency limit is contradicted by a slower measurement and supported by a faster one', () => {
  const claim = issue('XX-1', 'Checkout p95 latency is under 200 ms');
  const slow = auditIssues([claim, issue('XX-2', 'Checkout benchmark results', 'Checkout p95 latency measured at 450 ms for XX-1.')]);
  assert.equal(slow.claims[0].status, 'contradicted');
  assert.match(slow.claims[0].dimensions.empirical.note, /450 ms, above the claimed limit of 200 ms/);
  const fast = auditIssues([claim, issue('XX-2', 'Checkout benchmark results', 'Checkout p95 latency measured at 150 ms for XX-1.')]);
  assert.equal(fast.claims[0].status, 'supported');
});

test('every claimed number is checked, regardless of order', () => {
  const evidence = issue('XX-2', 'API benchmark results', 'Peak throughput measured at 2,500 rps for XX-1. API p95 latency measured at 450 ms.');
  for (const text of ['API handles 2,000 rps with p95 under 300 ms', 'API p95 under 300 ms while handling 2,000 rps']) {
    const audit = auditIssues([issue('XX-1', text), evidence]);
    assert.equal(audit.claims[0].status, 'contradicted', text);
  }
});

test('negated statements are not treated as claims', () => {
  const audit = auditIssues([
    issue('XX-1', 'API limits', 'The API does not support 10k rps yet.'),
    issue('XX-2', 'Load test results', 'Peak measured at 12,000 rps for the API.'),
  ]);
  assert.deepEqual(audit.claims, []);
  assert.equal(audit.stats.negated, 1);
});

test('a recovered failure is noted but does not contradict', () => {
  const audit = auditIssues([
    issue('XX-1', 'SSO', 'SSO login works with all supported identity providers.'),
    issue('XX-2', 'SSO test results', '214 of 214 checks passed for XX-1. 1 flaky test failed once and passed on rerun.'),
  ]);
  assert.equal(audit.claims[0].status, 'supported');
  assert.match(audit.claims[0].verdict, /not counted as a failure: "1 flaky test failed once/);
});

test('a failure about something else does not contradict', () => {
  const audit = auditIssues([
    issue('XX-1', 'API handles 2,000 rps'),
    issue('XX-2', 'API benchmark results', 'Peak throughput measured at 2,500 rps for the API.\nDashboard export failed during the run.'),
  ]);
  assert.equal(audit.claims[0].status, 'supported');
});

test('only lines starting "Synthetic sample" are skipped as disclaimers', () => {
  assert.deepEqual(sentences('Synthetic monitoring confirms the API handles 5,000 rps.\nSynthetic sample data. Ignore.'), [
    'Synthetic monitoring confirms the API handles 5,000 rps.',
  ]);
});

test('unrelated topics are not chained into one group', () => {
  const topics = ['checkout latency', 'search index', 'payment ledger', 'billing export', 'mobile login', 'audit log'];
  const issues = Array.from({ length: 36 }, (_, i) =>
    issue(`BIG-${i + 1}`, `${topics[i % 6]} item`, [0, 1, 2].map((j) => `The ${topics[(i + j) % 6]} supports ${1000 + ((i + j) % 9) * 100} users.`).join(' '), {
      created: `2026-11-01T09:${String(i).padStart(2, '0')}:00.000Z`,
      links: i ? [{ type: 'Relates', direction: 'outward', key: `BIG-${i}` }] : [],
    })
  );
  const { claims } = auditIssues(issues);
  assert.equal(claims.length, topics.length);
  for (const claim of claims) {
    const topic = topics.find((t) => claim.text.includes(t));
    assert.ok(topic, claim.text);
    assert.ok(claim.provenance.every((p) => p.quote.includes(topic)), `mixed topics in "${claim.text}"`);
  }
});

// Requirements round 2: boundaries, polarity, targets, content-based evidence, exposure, schema.

test('comparison words set bound and strictness', () => {
  const b = (t) => quantities(t).map(({ bound, strict }) => [bound, strict]);
  assert.deepEqual(b('under 200 ms'), [['max', true]]);
  assert.deepEqual(b('at most 200 ms'), [['max', false]]);
  assert.deepEqual(b('no more than 200 ms'), [['max', false]]);
  assert.deepEqual(b('more than 5,000 users'), [['min', true]]);
  assert.deepEqual(b('at least 5,000 users'), [['min', false]]);
  assert.deepEqual(b('no less than 5,000 users'), [['min', false]]);
  assert.deepEqual(b('handles 5,000 users'), [['min', false]]);
});

test('boundary values: strict bounds exclude the limit, inclusive bounds include it', () => {
  const cases = [
    ['API p95 latency under 200 ms', '200 ms', 'contradicted'],
    ['API p95 latency under 200 ms', '199 ms', 'supported'],
    ['API p95 latency at most 200 ms', '200 ms', 'supported'],
    ['API p95 latency at most 200 ms', '201 ms', 'contradicted'],
    ['API handles more than 5,000 users', '5,000 users', 'unverified'],
    ['API handles more than 5,000 users', '5,001 users', 'supported'],
    ['API handles at least 5,000 users', '5,000 users', 'supported'],
    ['API handles at least 5,000 users', '4,999 users', 'unverified'],
  ];
  for (const [claim, measured, status] of cases) {
    const audit = auditIssues([issue('XX-1', claim), issue('XX-2', 'API load test', `API measured at ${measured} for XX-1.`)]);
    assert.equal(audit.claims[0].status, status, `${claim} vs ${measured}`);
  }
});

test('negated statements are kept as structured claims with negative polarity', () => {
  const audit = auditIssues([issue('XX-1', 'Limits', 'The API does not support 10k rps.')], { includeStatements: true });
  assert.equal(audit.statements[0].polarity, 'negated');
  assert.equal(audit.statements[0].kind, 'assertion');
  assert.deepEqual(audit.negated, [{ members: ['XX-1#1'], keys: ['XX-1'], text: 'The API does not support 10k rps.' }]);
});

test('disagreement between issues is a dispute, not an empirical contradiction', () => {
  const claim = issue('XX-1', 'API spec', 'The API supports 10k rps.');
  const denial = issue('XX-2', 'API review', 'The API does not support 10k rps, see XX-1.');
  const disputed = auditIssues([claim, denial]);
  assert.equal(disputed.claims[0].status, 'disputed');
  assert.deepEqual(disputed.claims[0].disputedBy, ['XX-2']);
  assert.ok(disputed.claims[0].provenance.some((p) => p.id === 'XX-2' && p.role === 'disputes'));

  // Evidence decides; the dispute stays visible in the verdict.
  const measured = auditIssues([claim, denial, issue('XX-3', 'API load test', 'API peaked at 12,000 rps for XX-1.')]);
  assert.equal(measured.claims[0].status, 'supported');
  assert.match(measured.claims[0].verdict, /Also disputed: XX-2 says otherwise/);
});

test('targets and requirements are listed, not audited as facts', () => {
  const audit = auditIssues([issue('XX-1', 'Goals', 'The API must handle 10k rps by Q3.\nThe system should support 100k users by Q3.')]);
  assert.deepEqual(audit.claims, []);
  assert.equal(audit.targets.length, 2);
  // A hedged estimate is still an assertion, not a target.
  assert.equal(extractClaims(issue('XX-2', 'Estimate', 'The cluster should handle roughly 50k users.'))[0].kind, 'assertion');
});

test('evidence is recognized from sentence content, not the summary', () => {
  const claim = issue('XX-1', 'API handles 5,000 rps');
  const notes = auditIssues([claim, issue('XX-2', 'Tuesday notes', 'API peaked at 6,000 rps in the run for XX-1.')]);
  assert.equal(notes.claims[0].status, 'supported');
  assert.equal(notes.stats.evidence, 1);

  // A "results" summary with only an opinion in it is not evidence.
  const retro = auditIssues([claim, issue('XX-2', 'Retro results', 'Team agrees the API handles 5,000 rps, see XX-1.')]);
  assert.equal(retro.stats.evidence, 0);
  assert.equal(retro.claims[0].status, 'unsupported');
});

test('claims without evidence are shown, not hidden', () => {
  const audit = auditIssues([issue('XX-1', 'Search', 'Search works offline.')]);
  assert.equal(audit.claims.length, 1);
  assert.equal(audit.claims[0].status, 'unsupported');
  assert.equal(audit.stats.noEvidence, 1);
});

test('negated failure words are not failures', () => {
  assert.equal(isFailure('All payment records reconciled without discrepancies.'), false);
  assert.equal(isFailure('Run completed with no errors.'), false);
  assert.equal(isFailure('Found 3 errors.'), true);
});

test('every extracted claim matches the schema, and a custom extractor can replace the rules', () => {
  for (const i of loadIssues()) for (const c of extractClaims(i)) assert.deepEqual(validateClaim(c, i), [], c.text);
  const source = issue('XX-1', 'Anything', 'The API handles 5k rps.');
  const quoted = extractClaims(source)[0];
  assert.deepEqual(validateClaim(quoted, source), []);
  assert.match(validateClaim({ ...quoted, text: 'The API handles 6k rps.' }, source)[0], /not an exact quote/);
  assert.ok(validateClaim({ id: 'x' }).length > 0);

  const custom = (i) => [
    {
      id: `${i.key}#ai`,
      issueKey: i.key,
      field: 'description',
      text: 'Exports finish in under 30 ms.',
      kind: 'assertion',
      polarity: 'affirmed',
      quantities: [{ value: 30, unit: 'ms', bound: 'max', strict: true, text: '30' }],
      certainty: { level: 'medium', cue: null },
      outcome: null,
      refs: [],
      extractor: 'test-double',
    },
    { id: 'broken' },
  ];
  const audit = auditIssues([issue('XX-1', 'Anything', 'Exports finish in under 30 ms.')], { extractor: custom, includeStatements: true });
  assert.equal(audit.claims[0].text, 'Exports finish in under 30 ms.');
  assert.equal(audit.statements[0].extractor, 'test-double');
  assert.equal(audit.stats.invalid, 1);
});

// Subject-aware evidence: a matching unit alone never makes a measurement count.

const report = (key, text, cites = 'XX-1') => issue(key, 'Notes', `${text} See ${cites}.`);

test('subject mismatch: another system with the same unit neither supports nor contradicts', () => {
  const claim = issue('XX-1', 'Ingest', 'Ingest p95 latency is under 250 ms.');
  const other = auditIssues([claim, report('XX-2', 'Dashboard p95 latency measured at 2,000 ms.')]);
  assert.equal(other.claims[0].status, 'unverified');
  assert.match(other.claims[0].dimensions.empirical.note, /about something else/);

  const both = auditIssues([
    claim,
    report('XX-2', 'Dashboard p95 latency measured at 2,000 ms.'),
    report('XX-3', 'Ingest p95 latency measured at 240 ms.'),
  ]);
  assert.equal(both.claims[0].status, 'supported');
});

test('metric mismatch: p50 does not verify p95, CPU does not verify error rate', () => {
  const p50 = auditIssues([issue('XX-1', 'API', 'API p95 latency under 200 ms.'), report('XX-2', 'API p50 latency measured at 120 ms.')]);
  assert.equal(p50.claims[0].status, 'unverified');
  assert.match(p50.claims[0].dimensions.empirical.note, /different metric/);

  const cpu = auditIssues([issue('XX-1', 'API', 'API error rate below 1%.'), report('XX-2', 'API CPU measured at 40% during the run.')]);
  assert.ok(!['supported', 'contradicted'].includes(cpu.claims[0].status), cpu.claims[0].status);
});

test('scope mismatch: a staging result does not verify a production claim', () => {
  const audit = auditIssues([
    issue('XX-1', 'Checkout', 'Checkout handles 5,000 rps in production.'),
    report('XX-2', 'Checkout peaked at 6,000 rps in staging.'),
  ]);
  assert.equal(audit.claims[0].status, 'unverified');
  assert.match(audit.claims[0].dimensions.empirical.note, /in staging, but the claim is about production/);
});

test('ambiguous evidence: two subjects match equally and disagree', () => {
  const ev = report('XX-2', 'Search API p95 latency measured at 150 ms. Checkout API p95 latency measured at 450 ms.');
  const vague = auditIssues([issue('XX-1', 'API', 'API p95 latency under 200 ms.'), ev]);
  assert.equal(vague.claims[0].status, 'unverified');
  assert.match(vague.claims[0].dimensions.empirical.note, /Ambiguous evidence/);

  // Naming the subject resolves it.
  const specific = auditIssues([issue('XX-1', 'Checkout', 'Checkout API p95 latency under 200 ms.'), ev]);
  assert.equal(specific.claims[0].status, 'contradicted');
});

test('a bare reading counts only when its issue is linked to the claim', () => {
  const claim = issue('XX-1', 'Platform', 'The platform supports 50,000 concurrent users.');
  const link = [{ type: 'Relates', direction: 'outward', key: 'XX-1' }];
  const linked = issue('XX-2', 'Platform load test results', 'Peak load measured at 50,000 users.', { links: link });
  assert.equal(auditIssues([claim, linked]).claims[0].status, 'supported');
  const unlinked = issue('XX-2', 'Platform load test results', 'Peak load measured at 50,000 users.');
  assert.notEqual(auditIssues([claim, unlinked]).claims[0].status, 'supported');
});
