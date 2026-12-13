import api, { route } from '@forge/api';
import { normalizeIssue, normalizeProject } from './normalize';

export const ISSUE_FIELDS = [
  'summary',
  'description',
  'issuetype',
  'status',
  'priority',
  'labels',
  'parent',
  'created',
  'updated',
  'issuelinks',
];

// Hard cap so a huge project can't stall the page.
export const MAX_ISSUES = 500;

export class JiraError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Calls Jira as the current user, so Jira enforces their permissions.
async function request(path, options = {}) {
  const res = await api.asUser().requestJira(path, {
    ...options,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...options.headers },
  });
  if (!res.ok) throw new JiraError(res.status, await res.text());
  return res.json();
}

export async function listProjects() {
  const projects = [];
  let startAt = 0;
  for (;;) {
    const page = await request(route`/rest/api/3/project/search?startAt=${startAt}&maxResults=50&orderBy=name`);
    projects.push(...(page.values ?? []).map(normalizeProject));
    if (page.isLast || !page.values?.length) break;
    startAt += page.values.length;
  }
  return projects;
}

export async function listProjectIssues(projectId) {
  const issues = [];
  let nextPageToken;
  do {
    const page = await request(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify({
        jql: `project = ${projectId} ORDER BY created ASC`,
        fields: ISSUE_FIELDS,
        maxResults: 100,
        nextPageToken,
      }),
    });
    issues.push(...(page.issues ?? []).map(normalizeIssue));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && issues.length < MAX_ISSUES);

  return { issues: issues.slice(0, MAX_ISSUES), truncated: Boolean(nextPageToken) };
}
