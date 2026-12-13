import Resolver from '@forge/resolver';
import { MOCK_AUDIT } from '../data/mockAudit';
import { JiraError, listProjectIssues, listProjects } from '../jira/client';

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

resolver.define('getProjectIssues', async ({ payload }) => {
  const projectId = String(payload?.projectId ?? '');
  // Numeric ids only, so nothing user-supplied reaches the JQL string.
  if (!/^\d+$/.test(projectId)) return { ok: false, error: { status: 400, message: 'Select a project.' } };
  try {
    return { ok: true, ...(await listProjectIssues(projectId)) };
  } catch (e) {
    return toErrorResult(e);
  }
});

export const handler = resolver.getDefinitions();
