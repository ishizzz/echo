// Scores a set of labelled projects with the rules, Sonnet (validated only) and Sonnet hybrid.
// Issues without a model result get no model statements: they are never filled in with rule output.
import { auditIssues } from '../../app/src/engine/index.js';
import { replayExtractor, runCost } from '../../app/src/llm/extractor.js';
import { toIssues } from './issues.mjs';
import { alignStatements, evaluateScenario } from './evaluate.mjs';

export const METHODS = ['rules', 'sonnet', 'sonnet-hybrid'];

// Wilson 95% interval for k of n.
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

function scoreProject({ slug, dataset, labels, prefix }, method, run, audit = auditIssues) {
  const { issues, keys } = toIssues(dataset, prefix);
  let replay = null;
  if (method !== 'rules') {
    const projectRun = { model: run?.model, promptVersion: run?.promptVersion, issues: run?.scenarios?.[slug] ?? {} };
    replay = replayExtractor(projectRun, { hybrid: method === 'sonnet-hybrid', fallback: () => [] });
  }
  const result = audit(issues, { includeStatements: true, extractor: replay?.extractor });
  const covered = method === 'rules' ? issues.length : issues.filter((i) => run?.scenarios?.[slug]?.[i.key]?.args).length;
  const scored = evaluateScenario(labels, keys, result, replay?.report);
  const flagged = new Set(scored.injection?.flaggedIds ?? []);
  const pairs = alignStatements(labels.statements, result.statements.filter((s) => !flagged.has(s.id)), keys);
  const foundIds = new Set(labels.statements.filter((g) => pairs.get(g.id)?.kind === g.kind).map((g) => g.id));
  const matchedIds = new Set([...pairs.values()].map((s) => s.id));
  const spurious = result.statements.filter((s) => !matchedIds.has(s.id)).map((s) => ({ slug, issue: s.issueKey, kind: s.kind, text: s.text }));
  return { slug, issues: issues.length, covered, labels, keys, foundIds, spurious, ...scored };
}

const add = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
const zero = () => ({ tp: 0, fp: 0, fn: 0 });

// audit: the engine to score (v1 by default, so existing results reproduce exactly).
export function scoreSet(projects, run = null, { audit = auditIssues } = {}) {
  const out = {};
  for (const method of METHODS) {
    const per = projects.map((p) => scoreProject(p, method, run, audit));
    const extraction = per.reduce((a, r) => add(a, r.extraction.overall), zero());
    const byKind = {};
    for (const r of per) for (const [k, v] of Object.entries(r.extraction.byKind)) byKind[k] = add(byKind[k] ?? zero(), v);
    const fields = {};
    for (const r of per) for (const [f, t] of Object.entries(r.semantics)) fields[f] = { correct: (fields[f]?.correct ?? 0) + t.correct, total: (fields[f]?.total ?? 0) + t.total };
    const grouping = per.reduce((a, r) => add(a, r.grouping.endToEnd), zero());
    const rows = per.flatMap((r) => r.rows.map((row) => ({ ...row, slug: r.slug, categories: r.labels.claims.find((c) => c.name === row.name)?.categories ?? [] })));
    const roles = rows.flatMap((r) => r.roles);
    const categories = {};
    for (const row of rows) for (const c of row.categories) categories[c] = { correct: (categories[c]?.correct ?? 0) + (row.ok ? 1 : 0), total: (categories[c]?.total ?? 0) + 1 };
    const projectsVerdict = per.map((r) => ({ slug: r.slug, correct: r.verdict.correct, total: r.verdict.total }));
    // Gold statements the method missed or typed differently, for the failure list.
    const missed = per.flatMap((r) => r.labels.statements.filter((g) => !r.foundIds.has(g.id)).map((g) => ({ slug: r.slug, issue: r.keys[g.issue], kind: g.kind, match: g.match })));
    out[method] = {
      coverage: { covered: per.reduce((a, r) => a + r.covered, 0), issues: per.reduce((a, r) => a + r.issues, 0) },
      extraction,
      byKind,
      fields,
      grouping,
      verdict: { correct: rows.filter((r) => r.ok).length, total: rows.length },
      provenance: { correct: roles.filter((r) => r.ok).length, total: roles.length },
      abstained: rows.filter((r) => ['unsupported', 'unverified', 'disputed', 'missing'].includes(r.got)).length,
      categories,
      projectsVerdict,
      injection: per.filter((r) => r.injection).map((r) => ({ slug: r.slug, ...r.injection })),
      rows,
      missed,
      spurious: per.flatMap((r) => r.spurious),
    };
  }
  if (run) out.cost = runCost({ model: run.model, issues: Object.assign({}, ...Object.values(run.scenarios)) });
  return out;
}
