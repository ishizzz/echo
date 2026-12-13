import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlan, renderText, sampleLabel, toAdf, validateDataset } from './sample.mjs';

const dataset = JSON.parse(await readFile(new URL('../../data/sample/release-readiness.json', import.meta.url), 'utf8'));
const allTypes = new Set(['Epic', 'Story', 'Task', 'Bug']);
// Same shape as /rest/api/3/issueLinkType on a default Jira site.
const allLinks = new Map([
  ['Relates', { inward: 'relates to', outward: 'relates to' }],
  ['Blocks', { inward: 'is blocked by', outward: 'blocks' }],
]);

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

test('buildPlan is idempotent: existing issues and links are skipped', () => {
  const existing = {
    S2: { key: 'ECHO-2', outwardLinks: [], inwardLinks: [] },
    S3: { key: 'ECHO-3', outwardLinks: [{ type: 'Relates', key: 'ECHO-2' }], inwardLinks: [] },
  };
  const plan = buildPlan(dataset, { existing, issueTypes: allTypes, linkTypes: allLinks });
  assert.deepEqual(plan.skipIssues.map((s) => s.key), ['ECHO-2', 'ECHO-3']);
  assert.ok(!plan.createIssues.includes('S2'));
  assert.deepEqual(plan.skipLinks, [{ type: 'Relates', from: 'S3', to: 'S2' }]);
});

test('buildPlan: a symmetric link counts in either direction', () => {
  const existing = {
    S2: { key: 'ECHO-2', outwardLinks: [], inwardLinks: [] },
    // Stored as ECHO-2 relates to ECHO-3, the reverse of the dataset. Same meaning.
    S3: { key: 'ECHO-3', outwardLinks: [], inwardLinks: [{ type: 'Relates', key: 'ECHO-2' }] },
  };
  const plan = buildPlan(dataset, { existing, issueTypes: allTypes, linkTypes: allLinks });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.skipLinks, [{ type: 'Relates', from: 'S3', to: 'S2' }]);
});

test('buildPlan: a directional link must match direction', () => {
  const blocksLink = { type: 'Blocks', from: 'S10', to: 'S6' };

  // ECHO-10 blocks ECHO-6, as the dataset says: skipped, not duplicated.
  const correct = buildPlan(dataset, {
    existing: {
      S6: { key: 'ECHO-6', outwardLinks: [], inwardLinks: [{ type: 'Blocks', key: 'ECHO-10' }] },
      S10: { key: 'ECHO-10', outwardLinks: [{ type: 'Blocks', key: 'ECHO-6' }], inwardLinks: [] },
    },
    issueTypes: allTypes,
    linkTypes: allLinks,
  });
  assert.ok(correct.skipLinks.some((l) => l.from === 'S10' && l.type === 'Blocks'));
  assert.ok(!correct.createLinks.some((l) => l.from === 'S10' && l.type === 'Blocks'));

  // ECHO-6 blocks ECHO-10, the opposite: reported, never silently skipped or duplicated.
  const reversed = buildPlan(dataset, {
    existing: {
      S6: { key: 'ECHO-6', outwardLinks: [{ type: 'Blocks', key: 'ECHO-10' }], inwardLinks: [] },
      S10: { key: 'ECHO-10', outwardLinks: [], inwardLinks: [{ type: 'Blocks', key: 'ECHO-6' }] },
    },
    issueTypes: allTypes,
    linkTypes: allLinks,
  });
  assert.ok(reversed.errors.some((e) => e.includes('ECHO-6 already blocks ECHO-10')));
  assert.ok(!reversed.createLinks.some((l) => l.from === blocksLink.from && l.type === blocksLink.type));
  assert.ok(!reversed.skipLinks.some((l) => l.from === 'S10' && l.type === 'Blocks'));
});

test('buildPlan reports missing issue and link types', () => {
  const plan = buildPlan(dataset, {
    existing: {},
    issueTypes: new Set(['Task']),
    linkTypes: new Map([['Relates', { inward: 'relates to', outward: 'relates to' }]]),
  });
  assert.ok(plan.errors.some((e) => e.includes('Epic')));
  assert.ok(plan.errors.some((e) => e.includes('Blocks')));
});
