import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlan, linkRequest, linksOf, renderText, sampleLabel, toAdf, validateDataset } from './sample.mjs';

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

// A stand-in for Jira's link storage, following the documented reading of GET issuelinks: on issue A, an
// entry { outwardIssue: B } is labelled with the type's outward text ("A blocks B"). A POST body
// { inwardIssue: A, outwardIssue: B } is stored as that same link.
function fakeJira() {
  const records = [];
  return {
    post: (body) => records.push({ type: body.type.name, a: body.inwardIssue.key, b: body.outwardIssue.key }),
    issuelinks: (key) => [
      ...records.filter((r) => r.a === key).map((r) => ({ type: { name: r.type }, outwardIssue: { key: r.b } })),
      ...records.filter((r) => r.b === key).map((r) => ({ type: { name: r.type }, inwardIssue: { key: r.a } })),
    ],
    // How Jira shows the link on the "from" issue, e.g. "LARK-9 blocks LARK-30".
    reads: (key, linkTypes) =>
      records
        .filter((r) => r.a === key || r.b === key)
        .map((r) => (r.a === key ? `${key} ${linkTypes.get(r.type).outward} ${r.b}` : `${key} ${linkTypes.get(r.type).inward} ${r.a}`)),
    count: () => records.length,
  };
}

// Simulates one importer run: plan against what Jira reports, then create the planned issues and links.
function importRun(data, jira, keys) {
  const existing = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, { key, ...linksOf(jira.issuelinks(key)) }]));
  const plan = buildPlan(data, { existing, issueTypes: new Set(data.issues.map((i) => i.type)), linkTypes: allLinks });
  if (plan.errors.length) return plan;
  plan.createIssues.forEach((id) => (keys[id] = `LARK-${id.slice(1)}`));
  plan.createLinks.forEach((l) => jira.post(linkRequest(l, keys)));
  return plan;
}

const demo = JSON.parse(await readFile(new URL('../../data/demo/release-2.4.json', import.meta.url), 'utf8'));
const withFollowup = (d) => {
  const { links = [], ...issue } = d.followup;
  return { ...d, issues: [...d.issues, issue], links: [...d.links, ...links] };
};

test('linkRequest: a Blocks link is stored as "from blocks to"', () => {
  const jira = fakeJira();
  jira.post(linkRequest({ type: 'Blocks', from: 'R9', to: 'R30' }, { R9: 'LARK-9', R30: 'LARK-30' }));
  assert.deepEqual(jira.reads('LARK-9', allLinks), ['LARK-9 blocks LARK-30']);
  assert.deepEqual(jira.reads('LARK-30', allLinks), ['LARK-30 is blocked by LARK-9']);
});

test('linkRequest: a Relates link reads the same from either issue', () => {
  const jira = fakeJira();
  jira.post(linkRequest({ type: 'Relates', from: 'R3', to: 'R2' }, { R2: 'LARK-2', R3: 'LARK-3' }));
  assert.deepEqual(jira.reads('LARK-3', allLinks), ['LARK-3 relates to LARK-2']);
  assert.deepEqual(jira.reads('LARK-2', allLinks), ['LARK-2 relates to LARK-3']);
});

test('importer round trip: a repeated import finds every link it made and creates nothing', () => {
  const jira = fakeJira();
  const keys = {};
  const first = importRun(demo, jira, keys);
  assert.deepEqual(first.errors, []);
  assert.equal(jira.count(), demo.links.length);
  for (const l of demo.links.filter((x) => x.type === 'Blocks')) {
    assert.ok(jira.reads(keys[l.from], allLinks).includes(`${keys[l.from]} blocks ${keys[l.to]}`));
  }
  const again = importRun(demo, jira, keys);
  assert.deepEqual(again.errors, []);
  assert.deepEqual([again.createIssues.length, again.createLinks.length, again.skipLinks.length], [0, 0, demo.links.length]);
  assert.equal(jira.count(), demo.links.length);
});

test('importer round trip: the follow-up import adds only the follow-up issue and its links', () => {
  const jira = fakeJira();
  const keys = {};
  importRun(demo, jira, keys);
  const follow = importRun(withFollowup(demo), jira, keys);
  assert.deepEqual(follow.errors, []);
  assert.deepEqual(follow.createIssues, [demo.followup.id]);
  assert.equal(follow.createLinks.length, (demo.followup.links ?? []).length);
  assert.equal(follow.skipLinks.length, demo.links.length);
  const after = importRun(withFollowup(demo), jira, keys);
  assert.deepEqual([after.errors.length, after.createIssues.length, after.createLinks.length], [0, 0, 0]);
});

test('importer: links created by the old, reversed request are still reported, never skipped or duplicated', () => {
  const jira = fakeJira();
  const keys = Object.fromEntries(demo.issues.map((i) => [i.id, `LARK-${i.id.slice(1)}`]));
  // The pre-fix importer sent outwardIssue = from, inwardIssue = to.
  for (const l of demo.links) jira.post({ type: { name: l.type }, inwardIssue: { key: keys[l.to] }, outwardIssue: { key: keys[l.from] } });
  const plan = importRun(demo, jira, keys);
  const blocks = demo.links.filter((l) => l.type === 'Blocks');
  assert.equal(plan.errors.length, blocks.length);
  for (const l of blocks) assert.ok(plan.errors.some((e) => e.startsWith(`${keys[l.to]} already blocks ${keys[l.from]}`)));
  assert.equal(plan.createLinks.filter((l) => l.type === 'Blocks').length, 0);
  assert.equal(jira.count(), demo.links.length);
});
