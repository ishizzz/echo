import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlan, renderText, sampleLabel, toAdf, validateDataset } from './sample.mjs';

const dataset = JSON.parse(await readFile(new URL('../../data/sample/release-readiness.json', import.meta.url), 'utf8'));
const allTypes = new Set(['Epic', 'Story', 'Task', 'Bug']);
const allLinks = new Set(['Relates', 'Blocks']);

test('sample dataset is valid and sized for the demo', () => {
  assert.deepEqual(validateDataset(dataset), []);
  assert.ok(dataset.issues.length >= 8 && dataset.issues.length <= 12);
});

test('every synthetic result is labeled as synthetic', () => {
  const results = dataset.issues.filter((i) => /results|incident/i.test(i.summary));
  assert.ok(results.length >= 3);
  for (const issue of results) assert.match(issue.description[0], /^SYNTHETIC SAMPLE/);
});

test('validateDataset catches forward refs, unknown links and duplicates', () => {
  const bad = {
    issues: [
      { id: 'A', type: 'Task', summary: 'a', description: ['see {{B}}'] },
      { id: 'B', type: 'Task', summary: 'b', parent: 'C' },
      { id: 'B', type: 'Task', summary: 'dup' },
    ],
    links: [{ type: 'Relates', from: 'A', to: 'Z' }],
  };
  const errors = validateDataset(bad);
  assert.ok(errors.some((e) => e.includes('{{B}}')));
  assert.ok(errors.some((e) => e.includes('parent C')));
  assert.ok(errors.some((e) => e.includes('Duplicate id B')));
  assert.ok(errors.some((e) => e.includes('A -> Z')));
});

test('renderText swaps known placeholders and keeps unknown ones', () => {
  assert.equal(renderText('see {{S2}} and {{S9}}', { S2: 'ECHO-2' }), 'see ECHO-2 and {{S9}}');
});

test('toAdf ends with the synthetic notice in italics', () => {
  const doc = toAdf(['Hello {{S1}}'], { S1: 'ECHO-1' }, 'Synthetic.');
  assert.equal(doc.content[0].content[0].text, 'Hello ECHO-1');
  const last = doc.content.at(-1).content[0];
  assert.equal(last.text, 'Synthetic.');
  assert.deepEqual(last.marks, [{ type: 'em' }]);
});

test('sampleLabel is lowercase and label-safe', () => {
  assert.equal(sampleLabel(dataset, 'S10'), 'echo-sample-s10');
});

test('buildPlan creates everything on an empty project', () => {
  const plan = buildPlan(dataset, { existing: {}, issueTypes: allTypes, linkTypes: allLinks });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.createIssues.length, dataset.issues.length);
  assert.equal(plan.createLinks.length, dataset.links.length);
});

test('buildPlan is idempotent: existing issues and links are skipped in either direction', () => {
  const existing = {
    S2: { key: 'ECHO-2', outwardLinks: [], inwardLinks: [] },
    // S3 -> S2 recorded as an inward link on S3 (reverse direction) still counts.
    S3: { key: 'ECHO-3', outwardLinks: [], inwardLinks: [{ type: 'Relates', key: 'ECHO-2' }] },
  };
  const plan = buildPlan(dataset, { existing, issueTypes: allTypes, linkTypes: allLinks });
  assert.deepEqual(plan.skipIssues.map((s) => s.key), ['ECHO-2', 'ECHO-3']);
  assert.ok(!plan.createIssues.includes('S2'));
  assert.deepEqual(plan.skipLinks, [{ type: 'Relates', from: 'S3', to: 'S2' }]);
});

test('buildPlan reports missing issue and link types', () => {
  const plan = buildPlan(dataset, { existing: {}, issueTypes: new Set(['Task']), linkTypes: new Set(['Relates']) });
  assert.ok(plan.errors.some((e) => e.includes('Epic')));
  assert.ok(plan.errors.some((e) => e.includes('Blocks')));
});
