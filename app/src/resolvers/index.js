import Resolver from '@forge/resolver';
import { MOCK_AUDIT } from '../data/mockAudit';
import { JiraError, listProjectIssues, listProjects } from '../jira/client';
import { auditIssues } from '../engine/index.js';

const resolver = new Resolver();

// Maps Jira HTTP failures to messages the UI can show.
// Other errors are rethrown so Forge can show its own "Allow access" consent prompt.
export function toErrorResult(e) {
  if (!(e instanceof JiraError)) throw e;
  const status = e.status;
  const message =
    {
      401: 'Echo needs your permission to read Jira. Reload the page and allow access.',
      403: "You don't have permission to view this project.",
      404: "Project not found, or you don't have access to it.",
      429: 'Jira is rate limiting requests. Try again in a minute.',
    }[status] ?? 'Could not load data from Jira.';
  console.error(`Jira request failed (${status}): ${e.message}`);
  return { ok: false, error: { status, message } };
}

// Mock demo. Kept separate from live data on purpose.
resolver.define('runAudit', () => ({
  ...MOCK_AUDIT,
  completedAt: new Date().toISOString(),
}));

resolver.define('getProjects', async () => {
  try {
    return { ok: true, projects: await listProjects() };
  } catch (e) {
    return toErrorResult(e);
  }
});

// Numeric ids only, so nothing user-supplied reaches the JQL string.
const NO_PROJECT = { ok: false, error: { status: 400, message: 'Select a project.' } };
const projectIdOf = (payload) => {
  const id = String(payload?.projectId ?? '');
  return /^\d+$/.test(id) ? id : null;
};

resolver.define('getProjectIssues', async ({ payload }) => {
  const projectId = projectIdOf(payload);
  if (!projectId) return NO_PROJECT;
  try {
    return { ok: true, ...(await listProjectIssues(projectId)) };
  } catch (e) {
    return toErrorResult(e);
  }
});

// Live audit: reads the project's issues and runs the rule-based engine over them.
resolver.define('auditProject', async ({ payload }) => {
  const projectId = projectIdOf(payload);
  if (!projectId) return NO_PROJECT;
  const scope = String(payload?.projectName ?? 'Selected project').slice(0, 100);
  try {
    const { issues, truncated } = await listProjectIssues(projectId);
    return { ok: true, truncated, audit: auditIssues(issues, { scope }) };
  } catch (e) {
    return toErrorResult(e);
  }
});

export const handler = resolver.getDefinitions();
