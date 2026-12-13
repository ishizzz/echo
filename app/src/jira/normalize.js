// Turns raw Jira REST responses into the small shape the UI uses.
// Every field tolerates being missing, since Jira omits fields the user can't see.

const BLOCK_NODES = new Set(['paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem', 'tableRow']);

// Flattens an Atlassian Document Format tree to plain text.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text ?? '';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';

  const inner = (node.content ?? []).map(adfToText).join('');
  if (node.type === 'listItem') return `- ${inner.trim()}\n`;
  return BLOCK_NODES.has(node.type) ? `${inner}\n` : inner;
}

const cleanText = (text) => text.replace(/\n{3,}/g, '\n\n').trim();

function normalizeLink(link) {
  // Each link names the *other* issue on one side and the direction wording on the type.
  const outward = Boolean(link?.outwardIssue);
  const other = link?.outwardIssue ?? link?.inwardIssue;
  if (!other?.key) return null;
  return {
    id: link.id ?? null,
    type: link.type?.name ?? 'Unknown',
    direction: outward ? 'outward' : 'inward',
    label: (outward ? link.type?.outward : link.type?.inward) ?? link.type?.name ?? 'relates to',
    key: other.key,
    summary: other.fields?.summary ?? null,
  };
}

export function normalizeIssue(raw) {
  const f = raw?.fields ?? {};
  return {
    id: raw?.id ?? null,
    key: raw?.key ?? null,
    summary: f.summary ?? '',
    description: cleanText(adfToText(f.description)),
    issueType: f.issuetype?.name ?? null,
    status: f.status?.name ?? null,
    statusCategory: f.status?.statusCategory?.key ?? null,
    priority: f.priority?.name ?? null,
    labels: Array.isArray(f.labels) ? f.labels : [],
    parentKey: f.parent?.key ?? null,
    created: f.created ?? null,
    updated: f.updated ?? null,
    links: (f.issuelinks ?? []).map(normalizeLink).filter(Boolean),
  };
}

export const normalizeProject = (raw) => ({
  id: raw?.id ?? null,
  key: raw?.key ?? null,
  name: raw?.name ?? raw?.key ?? '',
});
