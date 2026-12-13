import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, normalizeIssue, normalizeProject } from '../src/jira/normalize.js';

const adf = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Supports ' }, { type: 'text', text: '50k users.' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Line one' }, { type: 'hardBreak' }, { type: 'text', text: 'Line two' }] },
    {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }],
    },
    { type: 'paragraph', content: [{ type: 'mention', attrs: { text: '@Sam' } }] },
  ],
};

test('adfToText flattens paragraphs, breaks, lists and mentions', () => {
  assert.equal(adfToText(adf), 'Supports 50k users.\nLine one\nLine two\n- item\n@Sam\n');
});

test('adfToText handles empty input', () => {
  assert.equal(adfToText(null), '');
  assert.equal(adfToText(undefined), '');
  assert.equal(adfToText({ type: 'doc' }), '');
  assert.equal(adfToText('plain'), 'plain');
});

test('normalizeIssue maps a full issue', () => {
  const issue = normalizeIssue({
    id: '10010',
    key: 'ECHO-3',
    fields: {
      summary: 'Provision launch infrastructure',
      description: adf,
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      priority: { name: 'High' },
      labels: ['echo-sample'],
      parent: { key: 'ECHO-1' },
      created: '2026-11-01T10:00:00.000+0000',
      updated: '2026-11-02T10:00:00.000+0000',
      issuelinks: [
        {
          id: '1',
          type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
          outwardIssue: { key: 'ECHO-2', fields: { summary: 'Capacity estimate' } },
        },
        {
          id: '2',
          type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
          inwardIssue: { key: 'ECHO-10' },
        },
      ],
    },
  });

  assert.equal(issue.key, 'ECHO-3');
  assert.equal(issue.issueType, 'Story');
  assert.equal(issue.status, 'In Progress');
  assert.equal(issue.statusCategory, 'indeterminate');
  assert.equal(issue.parentKey, 'ECHO-1');
  assert.match(issue.description, /^Supports 50k users\./);
  assert.ok(!issue.description.endsWith('\n'));
  assert.deepEqual(issue.links, [
    { id: '1', type: 'Relates', direction: 'outward', label: 'relates to', key: 'ECHO-2', summary: 'Capacity estimate' },
    { id: '2', type: 'Blocks', direction: 'inward', label: 'is blocked by', key: 'ECHO-10', summary: null },
  ]);
});

test('normalizeIssue fills defaults when fields are missing', () => {
  const issue = normalizeIssue({ id: '1', key: 'ECHO-1' });
  assert.deepEqual(issue, {
    id: '1',
    key: 'ECHO-1',
    summary: '',
    description: '',
    issueType: null,
    status: null,
    statusCategory: null,
    priority: null,
    labels: [],
    parentKey: null,
    created: null,
    updated: null,
    links: [],
  });
});

test('normalizeIssue tolerates null input and malformed links', () => {
  assert.equal(normalizeIssue(null).key, null);
  const issue = normalizeIssue({
    key: 'ECHO-2',
    fields: { labels: 'not-an-array', issuelinks: [{ type: { name: 'Relates' } }, null, { outwardIssue: { key: 'ECHO-9' } }] },
  });
  assert.deepEqual(issue.labels, []);
  assert.deepEqual(issue.links, [
    { id: null, type: 'Unknown', direction: 'outward', label: 'relates to', key: 'ECHO-9', summary: null },
  ]);
});

test('normalizeProject falls back to key when name is missing', () => {
  assert.deepEqual(normalizeProject({ id: '100', key: 'ECHO' }), { id: '100', key: 'ECHO', name: 'ECHO' });
  assert.deepEqual(normalizeProject(null), { id: null, key: null, name: '' });
});
