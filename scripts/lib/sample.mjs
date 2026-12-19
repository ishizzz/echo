// Pure helpers for the sample importer. No network calls, so they are easy to test.

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

export const sampleLabel = (dataset, id) => `${dataset.label}-${id.toLowerCase()}`;

// Returns a list of problems. Empty list means the dataset is usable.
export function validateDataset(dataset) {
  const errors = [];
  const seen = new Set();

  for (const issue of dataset.issues) {
    if (seen.has(issue.id)) errors.push(`Duplicate id ${issue.id}`);
    if (!issue.type || !issue.summary) errors.push(`${issue.id}: type and summary are required`);
    if (issue.parent && !seen.has(issue.parent)) errors.push(`${issue.id}: parent ${issue.parent} must come earlier`);

    // References must point to earlier issues so their keys exist at creation time.
    for (const line of issue.description ?? []) {
      for (const [, ref] of line.matchAll(PLACEHOLDER)) {
        if (!seen.has(ref)) errors.push(`${issue.id}: reference {{${ref}}} must point to an earlier issue`);
      }
    }
    seen.add(issue.id);
  }

  for (const link of dataset.links ?? []) {
    if (!seen.has(link.from) || !seen.has(link.to)) errors.push(`Link ${link.from} -> ${link.to}: unknown issue`);
  }
  return errors;
}

export const renderText = (text, keys) => text.replace(PLACEHOLDER, (match, id) => keys[id] ?? match);

// Builds an Atlassian Document Format description, ending with the synthetic-data notice.
export function toAdf(paragraphs, keys, note) {
  const para = (text, italic = false) => ({
    type: 'paragraph',
    content: [{ type: 'text', text, ...(italic && { marks: [{ type: 'em' }] }) }],
  });
  return {
    type: 'doc',
    version: 1,
    content: [...paragraphs.map((p) => para(renderText(p, keys))), para(note, true)],
  };
}

// Jira link direction. A link record names two issues, and each is labelled by the side it sits on:
//   GET  /issue/X (issuelinks): an entry { outwardIssue: Y } reads "X <outward> Y" (X blocks Y);
//                               an entry { inwardIssue: Y } reads "X <inward> Y" (X is blocked by Y).
//   POST /issueLink: { inwardIssue: A, outwardIssue: B } creates "A <outward> B" (A blocks B), so that
//                    GET /issue/A lists { outwardIssue: B }.
// The two calls must be read the same way, or a re-run sees every directional link it made as reversed.
export function linksOf(issuelinks = []) {
  return {
    outwardLinks: issuelinks.filter((l) => l.outwardIssue).map((l) => ({ type: l.type.name, key: l.outwardIssue.key })),
    inwardLinks: issuelinks.filter((l) => l.inwardIssue).map((l) => ({ type: l.type.name, key: l.inwardIssue.key })),
  };
}

// Request body that makes Jira store "<from> <outward> <to>", e.g. "from blocks to".
export function linkRequest(link, keys) {
  return { type: { name: link.type }, inwardIssue: { key: keys[link.from] }, outwardIssue: { key: keys[link.to] } };
}

// existing: { [sampleId]: { key, outwardLinks: [{ type, key }], inwardLinks: [{ type, key }] } }
// linkTypes: Map of name -> { inward, outward } from /rest/api/3/issueLinkType
export function buildPlan(dataset, { existing, issueTypes, linkTypes }) {
  const errors = [];

  const missingTypes = [...new Set(dataset.issues.map((i) => i.type))].filter((t) => !issueTypes.has(t));
  if (missingTypes.length) errors.push(`Issue types not in project: ${missingTypes.join(', ')}`);

  const missingLinks = [...new Set((dataset.links ?? []).map((l) => l.type))].filter((t) => !linkTypes.has(t));
  if (missingLinks.length) errors.push(`Link types not on site: ${missingLinks.join(', ')}`);

  const createIssues = dataset.issues.filter((i) => !existing[i.id]).map((i) => i.id);
  const skipIssues = dataset.issues.filter((i) => existing[i.id]).map((i) => ({ id: i.id, key: existing[i.id].key }));

  const createLinks = [];
  const skipLinks = [];
  for (const link of dataset.links ?? []) {
    const from = existing[link.from];
    const to = existing[link.to];
    const has = (list) => list.some((l) => l.type === link.type && l.key === to.key);
    // On issue X, an outward link to Y reads "X <outward> Y", e.g. "X blocks Y".
    const forward = from && to && has(from.outwardLinks);
    const reverse = from && to && has(from.inwardLinks);
    const type = linkTypes.get(link.type);
    // Symmetric types ("relates to" both ways) have no direction to get wrong.
    const symmetric = type && type.inward.toLowerCase() === type.outward.toLowerCase();

    if (forward || (reverse && symmetric)) skipLinks.push(link);
    else if (reverse) {
      errors.push(
        `${to.key} already ${type.outward} ${from.key}, the opposite of the dataset (${from.key} ${type.outward} ${to.key}). Fix it in Jira first.`
      );
    } else createLinks.push(link);
  }

  return { errors, createIssues, skipIssues, createLinks, skipLinks };
}
