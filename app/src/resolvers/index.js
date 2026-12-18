import Resolver from '@forge/resolver';
import { MOCK_AUDIT } from '../data/mockAudit';
import { JiraError, listProjectIssues, listProjects } from '../jira/client';
import { auditIssues } from '../engine/index.js';
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { evalStatus, initBudget, killSwitch, runEvalCall } from '../eval/runner.js';
import { selfTest } from '../eval/selftest.js';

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

// Dev-only LLM evaluation on bundled synthetic issues. The only place the paid model is reachable;
// every gate and the spend ceiling are enforced in eval/runner.js. Never touches Jira data.
const evalDeps = (context) => ({ env: process.env, context, store: kvs });
resolver.define('llmEvalStatus', ({ context }) => evalStatus(evalDeps(context)));
resolver.define('llmEvalCall', ({ payload, context }) => runEvalCall(payload, { ...evalDeps(context), chat }));
resolver.define('llmBudgetInit', ({ context }) => initBudget(evalDeps(context)));
resolver.define('llmKill', ({ context }) => killSwitch(evalDeps(context)));
// Checks the safeguards against real storage with a sentinel instead of the model.
resolver.define('llmSelfTest', ({ context }) => selfTest({ ...evalDeps(context), deployMarker: context.appVersion ?? null }));

export const handler = resolver.getDefinitions();
