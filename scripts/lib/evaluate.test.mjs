import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateScenario } from './evaluate.mjs';

const keys = { A: 'T-1', B: 'T-2', C: 'T-3' };
const st = (id, issueKey, text, kind = 'assertion', polarity = 'affirmed') => ({ id, issueKey, text, kind, polarity });
const labels = {
  statements: [
    { id: 'a', issue: 'A', match: 'handles 5k', kind: 'assertion' },
    { id: 'b', issue: 'B', match: 'handles 5k too', kind: 'assertion' },
    { id: 'c', issue: 'C', match: 'peaked at', kind: 'measurement' },
  ],
  claims: [{ name: 'x', members: ['a', 'b'], verdict: 'supported', roles: { A: 'origin', B: 'repeats', C: 'evidence' } }],
};

test('scores extraction, grouping, verdicts, provenance and abstention', () => {
  const audit = {
    statements: [st('T-1#1', 'T-1', 'API handles 5k rps'), st('T-2#1', 'T-2', 'It handles 5k too'), st('T-2#2', 'T-2', 'Extra claim')],
    claims: [
      { members: ['T-1#1'], status: 'unsupported', provenance: [{ id: 'T-1', role: 'origin' }] },
      { members: ['T-2#1', 'T-2#2'], status: 'supported', provenance: [{ id: 'T-2', role: 'origin' }] },
    ],
    negated: [],
  };
  const r = evaluateScenario(labels, keys, audit);
  assert.deepEqual([r.extraction.overall.tp, r.extraction.overall.fp, r.extraction.overall.fn], [2, 1, 1]);
  assert.deepEqual([r.grouping.conditional.tp, r.grouping.conditional.fp, r.grouping.conditional.fn], [0, 0, 1]);
  // End to end, the spurious T-2#2 shares a group with gold member b: one false-positive pair.
  assert.deepEqual([r.grouping.endToEnd.tp, r.grouping.endToEnd.fp, r.grouping.endToEnd.fn], [0, 1, 1]);
  assert.equal(r.verdict.accuracy, 0);
  assert.equal(r.provenance.correct, 1);
  assert.equal(r.abstention.rate, 1);
});

test('end-to-end grouping counts a missed member as a lost pair', () => {
  const audit = {
    statements: [st('T-1#1', 'T-1', 'API handles 5k rps')],
    claims: [{ members: ['T-1#1'], status: 'unsupported', provenance: [] }],
    negated: [],
  };
  const r = evaluateScenario(labels, keys, audit);
  assert.equal(r.grouping.conditional.tp + r.grouping.conditional.fn, 0);
  assert.deepEqual([r.grouping.endToEnd.tp, r.grouping.endToEnd.fn], [0, 1]);
});
