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
  assert.match(f.sources, /no independent evidence/);
  assert.doesNotMatch(JSON.stringify(f), /Single source, nothing else mentions it/);
});

test('a lower test load reads as insufficient evidence, not a contradiction', () => {
  const f = find(view('pipeline-cutover'), /8,000 records per second/);
  assert.equal(f.status, 'unverified');
  assert.equal(f.comparison.insufficient, true);
  assert.match(f.comparison.reading, /insufficient evidence, not a contradiction/);
  assert.equal(f.comparison.unit, 'records/s');
});

test('when the deciding sentence cannot be identified, it says so instead of guessing', () => {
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
  assert.match(f.measurement.reason, /several measurements/);
  assert.equal(f.graph.find((g) => g.role === 'evidence').quote, null);
  assert.equal(f.comparison, null);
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
