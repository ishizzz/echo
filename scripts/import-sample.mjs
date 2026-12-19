#!/usr/bin/env node
// Imports a synthetic dataset into a dedicated Jira test project. Creates issues and links only: it never
// edits or deletes anything, and refuses a project that holds other issues.
// Dry run by default. Pass --apply to write. Safe to re-run: issues are matched by label.
//
// Usage:
//   JIRA_SITE=your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=... \
//     node scripts/import-sample.mjs --project ECHO [--dataset data/demo/release-2.4.json] [--followup] [--apply]
// --followup adds the dataset's follow-up report (after the main import), for the re-audit demo.

import { readFile } from 'node:fs/promises';
import { buildPlan, sampleLabel, toAdf, validateDataset } from './lib/sample.mjs';

const args = process.argv.slice(2);
const DATASET = args.includes('--dataset') ? new URL(args[args.indexOf('--dataset') + 1], `file://${process.cwd()}/`) : new URL('../data/sample/release-readiness.json', import.meta.url);
const apply = args.includes('--apply');
const projectKey = args[args.indexOf('--project') + 1];
const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;

if (!args.includes('--project') || !projectKey || projectKey.startsWith('--')) fail('Missing --project <KEY>');
if (!/^[A-Z][A-Z0-9_]+$/.test(projectKey)) fail(`Invalid project key: ${projectKey}`);
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) fail('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN');

const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`;

async function jira(method, path, body) {
  const res = await fetch(`https://${JIRA_SITE}${path}`, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${method} ${path} -> ${res.status}: ${text}`), { status: res.status });
  return text ? JSON.parse(text) : null;
}

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

// Finds sample issues already in the project, keyed by sample id.
async function findExisting(dataset) {
  const existing = {};
  let nextPageToken;
  do {
    const page = await jira('POST', '/rest/api/3/search/jql', {
      jql: `project = "${projectKey}" AND labels = "${dataset.label}"`,
      fields: ['labels', 'issuelinks'],
      maxResults: 100,
      nextPageToken,
    });
    for (const issue of page.issues) {
      const sample = dataset.issues.find((s) => issue.fields.labels.includes(sampleLabel(dataset, s.id)));
      if (!sample) continue;
      const links = issue.fields.issuelinks ?? [];
      existing[sample.id] = {
        key: issue.key,
        outwardLinks: links.filter((l) => l.outwardIssue).map((l) => ({ type: l.type.name, key: l.outwardIssue.key })),
        inwardLinks: links.filter((l) => l.inwardIssue).map((l) => ({ type: l.type.name, key: l.inwardIssue.key })),
      };
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return existing;
}

async function main() {
  const raw = JSON.parse(await readFile(DATASET, 'utf8'));
  const follow = args.includes('--followup');
  if (follow && !raw.followup) fail('This dataset has no follow-up report.');
  const { links: followLinks = [], ...followIssue } = raw.followup ?? {};
  const dataset = follow ? { ...raw, issues: [...raw.issues, followIssue], links: [...(raw.links ?? []), ...followLinks] } : raw;
  if (follow && !args.includes('--apply')) console.log('Follow-up mode: only issues not yet in the project are created.');
  const problems = validateDataset(dataset);
  if (problems.length) fail(`Invalid dataset:\n  ${problems.join('\n  ')}`);

  try {
    await jira('GET', `/rest/api/3/project/${encodeURIComponent(projectKey)}`);
  } catch (e) {
    if (e.status === 404) fail(`Project ${projectKey} not found. Create it in Jira first (see docs/sample-data.md).`);
    throw e;
  }

  const meta = await jira('GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
  const issueTypes = new Set((meta.issueTypes ?? meta.values ?? []).map((t) => t.name));
  const linkTypes = new Map(
    (await jira('GET', '/rest/api/3/issueLinkType')).issueLinkTypes.map((t) => [t.name, { inward: t.inward, outward: t.outward }])
  );
  const existing = await findExisting(dataset);
  const { count: total } = await jira('POST', '/rest/api/3/search/approximate-count', {
    jql: `project = "${projectKey}"`,
  });
  const others = Math.max(0, total - Object.keys(existing).length);

  const plan = buildPlan(dataset, { existing, issueTypes, linkTypes });
  if (plan.errors.length) fail(plan.errors.join('\n'));

  console.log(`Site: ${JIRA_SITE}  Project: ${projectKey}  Mode: ${apply ? 'APPLY' : 'DRY RUN'}`);
  console.log(`Project has ${total} issues (${Object.keys(existing).length} from earlier sample imports, ${others} other).\n`);
  // A dedicated test project should hold nothing but sample issues.
  if (apply && others && !args.includes('--allow-nonempty')) {
    fail(`${projectKey} has ${others} non-sample issues. Use a dedicated project, or pass --allow-nonempty.`);
  }
  console.log(`Issues to create (${plan.createIssues.length}):`);
  for (const id of plan.createIssues) {
    const s = dataset.issues.find((i) => i.id === id);
    console.log(`  + ${id.padEnd(4)} ${s.type.padEnd(6)} ${s.summary}`);
  }
  console.log(`Issues already present (${plan.skipIssues.length}): ${plan.skipIssues.map((s) => s.key).join(', ') || '-'}`);
  console.log(`Links to create (${plan.createLinks.length}):`);
  const summary = (id) => dataset.issues.find((i) => i.id === id).summary;
  for (const l of plan.createLinks) {
    console.log(`  + ${l.from} ${linkTypes.get(l.type).outward} ${l.to}  (${summary(l.from)} -> ${summary(l.to)})`);
  }
  console.log(`Links already present: ${plan.skipLinks.length}\n`);

  if (!apply) {
    console.log('Dry run only. Nothing was written. Re-run with --apply to create the above.');
    return;
  }

  const keys = Object.fromEntries(Object.entries(existing).map(([id, e]) => [id, e.key]));

  for (const id of plan.createIssues) {
    const s = dataset.issues.find((i) => i.id === id);
    const fields = {
      project: { key: projectKey },
      issuetype: { name: s.type },
      summary: s.summary,
      description: toAdf(s.description, keys, dataset.note),
      labels: [dataset.label, sampleLabel(dataset, id)],
      ...(s.parent && { parent: { key: keys[s.parent] } }),
    };
    // Priority is optional: some projects don't have it on the create screen.
    const created = await jira('POST', '/rest/api/3/issue', { fields: { ...fields, ...(s.priority && { priority: { name: s.priority } }) } }).catch((e) => {
      if (e.status !== 400 || !/priority/i.test(e.message)) throw e;
      console.log(`  (priority not settable in ${projectKey}; created without it)`);
      return jira('POST', '/rest/api/3/issue', { fields });
    });
    keys[id] = created.key;
    console.log(`Created ${created.key} (${id})`);
    // Status, best effort: one transition straight to the named status, only on the issue just created.
    if (s.status && !/^(to do|open|backlog)$/i.test(s.status)) {
      const { transitions = [] } = await jira('GET', `/rest/api/3/issue/${created.key}/transitions`);
      const t = transitions.find((x) => x.to?.name?.toLowerCase() === s.status.toLowerCase());
      if (t) await jira('POST', `/rest/api/3/issue/${created.key}/transitions`, { transition: { id: t.id } });
      else console.log(`  (no direct transition to "${s.status}" in this workflow; left in its initial status)`);
    }
  }

  // Per the Jira REST spec, outwardIssue is the "from" issue: from blocks to.
  for (const l of plan.createLinks) {
    await jira('POST', '/rest/api/3/issueLink', {
      type: { name: l.type },
      outwardIssue: { key: keys[l.from] },
      inwardIssue: { key: keys[l.to] },
    });
    console.log(`Linked ${keys[l.from]} ${linkTypes.get(l.type).outward} ${keys[l.to]}`);
  }
  console.log('\nDone.');
}

main().catch((e) => fail(e.message));
