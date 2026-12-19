import Resolver from '@forge/resolver';
import { MOCK_AUDIT } from '../data/mockAudit';
import { JiraError, listProjectIssues, listProjects } from '../jira/client';
import { auditIssues } from '../engine-v2/index.js';
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { evalStatus, heldoutState, initBudget, killSwitch, runEvalCall } from '../eval/runner.js';
import { selfTest } from '../eval/selftest.js';
import { withRuntimeEnvironment } from '../eval/environment.js';
import { Queue } from '@forge/events';
import { QUEUE, aiAuditResult, jobStatus, liveGate, planAudit, startAudit } from '../ai/audit.js';
import { recordedAudit, recordedScenarioList } from '../ai/recorded.js';
import { buildView } from '../view/model.js';
import { annotateConnections } from '../ai/relations.js';
import { killed } from '../eval/budget.js';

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

// Developer tools (mock audit, LLM evaluation) are for the allowed account only, checked on every call.
const isDeveloper = (context) => process.env.ECHO_LLM_EVAL === 'on' && Boolean(context?.accountId) && process.env.ECHO_LLM_EVAL_ACCOUNT === context.accountId;
resolver.define('devAccess', ({ context }) => ({ allowed: isDeveloper(context) }));

// Mock demo, developer only. Kept separate from live data on purpose.
resolver.define('runAudit', ({ context }) => (isDeveloper(context) ? { ...MOCK_AUDIT, completedAt: new Date().toISOString() } : { ok: false, reason: 'Developer tools are not available for this account.' }));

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
    const audit = annotateConnections(auditIssues(issues, { scope }), issues);
    return { ok: true, mode: 'rules', truncated, audit, view: buildView(audit, issues) };
  } catch (e) {
    return toErrorResult(e);
  }
});

// Dev-only LLM evaluation on bundled synthetic issues. The only place the paid model is reachable;
// every gate and the spend ceiling are enforced in eval/runner.js. Never touches Jira data.
const evalDeps = (context) => ({ env: process.env, context: withRuntimeEnvironment(context), store: kvs });
resolver.define('llmEvalStatus', ({ context }) => evalStatus(evalDeps(context)));
resolver.define('llmEvalCall', ({ payload, context }) => runEvalCall(payload, { ...evalDeps(context), chat }));
resolver.define('llmBudgetInit', ({ context }) => initBudget(evalDeps(context)));
resolver.define('llmHeldoutState', ({ context }) => heldoutState(evalDeps(context)));
resolver.define('llmKill', ({ context }) => killSwitch(evalDeps(context)));
// Checks the safeguards against real storage with a sentinel instead of the model.
resolver.define('llmSelfTest', ({ context }) => selfTest({ ...evalDeps(context), deployMarker: context.appVersion ?? null }));

// AI-enhanced audit. Issues are always read as the current user, so Jira permissions apply to
// estimates, jobs and cached results alike. Paid calls run only in the background job (ai/consumer.js).
const aiDeps = (context) => ({ env: process.env, context: withRuntimeEnvironment(context), store: kvs });
const withIssues = async (payload, fn) => {
  const projectId = projectIdOf(payload);
  if (!projectId) return NO_PROJECT;
  try {
    const { issues, truncated } = await listProjectIssues(projectId);
    return await fn(projectId, issues, truncated);
  } catch (e) {
    return toErrorResult(e);
  }
};

// Everyone but the developer sees one plain explanation instead of the internal gate reason.
export const AI_UNAVAILABLE =
  'AI-enhanced audit is off on this installation, so no issue text is sent to a model. Rule-based extraction may miss claims that AI would find; Explore demo shows AI extraction.';
const aiReason = (context, reason) => (isDeveloper(context) ? reason : AI_UNAVAILABLE);

resolver.define('aiAuditEstimate', ({ payload, context }) =>
  withIssues(payload, async (projectId, issues) => {
    const g = liveGate(process.env, withRuntimeEnvironment(context), projectId);
    if (!g.ok) return { ok: true, enabled: false, reason: aiReason(context, g.reason) };
    const off = await killed(kvs, process.env).catch(() => 'Kill switch state unknown.');
    if (off) return { ok: true, enabled: false, reason: aiReason(context, `Paid calls are switched off: ${off}`) };
    return { ok: true, enabled: true, plan: await planAudit(issues, kvs) };
  })
);

resolver.define('aiAuditStart', ({ payload, context }) =>
  withIssues(payload, async (projectId, issues) => {
    const res = await startAudit({ projectId, issues, ...aiDeps(context), queue: new Queue({ key: QUEUE }) });
    return res.ok || isDeveloper(context) ? res : { ...res, reason: AI_UNAVAILABLE };
  })
);

resolver.define('aiAuditStatus', ({ payload }) => jobStatus(payload?.jobId, { store: kvs }));

resolver.define('aiAuditResult', ({ payload, context }) =>
  withIssues(payload, (projectId, issues, truncated) => {
    const g = liveGate(process.env, withRuntimeEnvironment(context), projectId);
    if (!g.ok) return { ok: false, error: { message: aiReason(context, g.reason) } };
    const scope = String(payload?.projectName ?? 'Selected project').slice(0, 100);
    const jobId = /^[\w-]{1,40}$/.test(payload?.jobId ?? '') ? payload.jobId : null;
    return aiAuditResult({ issues, scope, store: kvs, truncated, jobId });
  })
);

// Recorded AI demo: open to everyone, no model calls.
resolver.define('recordedScenarios', () => recordedScenarioList());
resolver.define('recordedAudit', ({ payload }) => recordedAudit(String(payload?.scenario ?? '')));

export const handler = resolver.getDefinitions();
