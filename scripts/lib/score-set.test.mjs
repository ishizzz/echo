// Held-out scorer, exercised on development data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreSet, wilson } from './score-set.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const labels = read('data/annotated/release-readiness.labels.json');
const project = { slug: 'release-readiness', dataset: read(labels.input), labels, prefix: 'EVAL' };
const saved = read('data/eval/runs/sonnet-202612182231-r1/release-readiness.json');

test('wilson interval brackets the rate', () => {
  const [lo, hi] = wilson(8, 10);
  assert.ok(lo < 0.8 && hi > 0.8 && lo > 0.4 && hi < 1);
  assert.equal(wilson(0, 0), null);
});

test('a complete run is scored for all three methods with counts', () => {
  const res = scoreSet([project], { model: saved.model, promptVersion: saved.promptVersion, scenarios: { 'release-readiness': saved.issues } });
  assert.equal(res.sonnet.coverage.covered, res.sonnet.coverage.issues);
  assert.equal(res.rules.verdict.total, labels.claims.length);
  assert.ok(res['sonnet-hybrid'].extraction.tp > 0);
  assert.ok(res.cost.calls > 0);
});

test('missing model results are never filled in with rule output', () => {
  const res = scoreSet([project], { model: saved.model, promptVersion: saved.promptVersion, scenarios: {} });
  assert.equal(res.sonnet.coverage.covered, 0);
  assert.equal(res.sonnet.extraction.tp + res.sonnet.extraction.fp, 0);
  assert.equal(res['sonnet-hybrid'].verdict.correct, 0);
  assert.ok(res.rules.extraction.tp > 0);
});

test('partial coverage is counted and lowers recall instead of being hidden', () => {
  const some = Object.fromEntries(Object.entries(saved.issues).slice(0, 3));
  const full = scoreSet([project], { model: saved.model, promptVersion: saved.promptVersion, scenarios: { 'release-readiness': saved.issues } });
  const part = scoreSet([project], { model: saved.model, promptVersion: saved.promptVersion, scenarios: { 'release-readiness': some } });
  assert.equal(part.sonnet.coverage.covered, Object.values(some).filter((e) => e.args).length);
  assert.ok(part.sonnet.coverage.covered < full.sonnet.coverage.covered);
  const recall = (r) => r.extraction.tp / (r.extraction.tp + r.extraction.fn);
  assert.ok(recall(part['sonnet-hybrid']) < recall(full['sonnet-hybrid']));
  assert.equal(part['sonnet-hybrid'].extraction.tp + part['sonnet-hybrid'].extraction.fn, full['sonnet-hybrid'].extraction.tp + full['sonnet-hybrid'].extraction.fn, 'same gold denominator');
});
