// Display model for the audit UI, derived only from the audit result and the issues it was built from.
// Presentation only: statuses, verdicts and deciding evidence come from the engine and are never changed here.
import { isUntested, quantities, sentences } from '../engine/text.js';
import { connectionOf } from '../ai/relations.js';

export const PRIORITY = { contradicted: 0, disputed: 1, unsupported: 2, unverified: 3, supported: 4 };
export const STATUS_LABEL = { contradicted: 'Contradicted', disputed: 'Disputed', unsupported: 'Unsupported', unverified: 'Not verified', supported: 'Supported' };
const STATING = new Set(['origin', 'repeats', 'strengthens']);
const RANK = { low: 0, medium: 1, high: 2 };
const fmt = (n) => n.toLocaleString('en-US');
// "records" read from "records per second" is a rate.
export const unitLabel = (unit, text = '') => (/per second|\/s\b|per sec/i.test(text) && unit !== 'rps' ? `${unit}/s` : unit);
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "Certainty: high ("proven")." -> { level: 'high', cue: 'proven' }. Written by the engine for each stating issue.
function certaintyOf(step) {
  const m = /Certainty: (low|medium|high)(?: \("([^"]+)"\))?/.exec(step.note ?? '');
  return m ? { level: m[1], cue: m[2] ?? null } : null;
}

// The evidence behind the verdict, exactly as the engine recorded it (engine v2 `basis`): the statement,
// its issue and why it qualified. Nothing is reconstructed here; without a recorded basis, none is shown.
export function contributingMeasurement(claim) {
  const basis = claim.basis ?? [];
  const used = basis.find((b) => b.decides);
  if (used) {
    return {
      basis: 'exact',
      failure: used.outcome === 'fail',
      key: used.key,
      sentence: used.statement,
      reason: used.reason,
      ...(used.value !== undefined ? { value: used.value, unit: used.unit } : {}),
    };
  }
  if (basis.length) return { basis: 'related', key: basis[0].key, sentence: basis[0].statement, reason: basis[0].reason };
  const evidenceKeys = claim.provenance.filter((p) => p.role === 'evidence').map((p) => p.id);
  return evidenceKeys.length ? { basis: 'unknown', keys: evidenceKeys, reason: 'the engine recorded no deciding statement' } : null;
}

// Notes in an evidence issue that say what was not tested, other than the limit the engine tied to the claim.
function otherNotes(issue, shown) {
  return sentences(`${issue?.description ?? ''}`).filter((x) => isUntested(x) && x !== shown);
}

// Claimed vs measured, worded by the engine's verdict: a lower test load is missing evidence, not a contradiction.
function comparison(claim, claimed, m) {
  if (!claimed || !m || m.basis !== 'exact' || m.failure || m.value === undefined || m.unit !== claimed.unit) return null;
  const u = unitLabel(m.unit, claim.text);
  const within = claimed.bound === 'max' ? m.value <= claimed.value : m.value >= claimed.value;
  const reading = {
    supported: `Measured ${fmt(m.value)} ${u}, within the claim.`,
    contradicted: `Measured ${fmt(m.value)} ${u}, outside the claimed limit.`,
    unverified: within
      ? `Measured ${fmt(m.value)} ${u}, but the evidence is partial.`
      : `Tested only at ${fmt(m.value)} ${u}. ${fmt(claimed.value)} ${u} was not tested: insufficient evidence, not a contradiction.`,
  }[claim.status];
  if (!reading) return null;
  return { claimed: { value: claimed.value, bound: claimed.bound }, measured: { value: m.value, key: m.key }, unit: u, insufficient: claim.status === 'unverified' && !within, reading };
}

function sourcesText(steps) {
  const stating = steps.filter((s) => STATING.has(s.role));
  const keys = (role) => [...new Set(steps.filter((s) => s.role === role).map((s) => s.id))];
  const origins = keys('origin');
  const derived = stating.length - origins.length;
  const parts = [`Stated in ${plural(new Set(stating.map((s) => s.id)).size, 'issue')}`];
  if (derived > 0) parts[0] += ` (${plural(origins.length, 'original source')}, ${derived} restate${derived === 1 ? 's' : ''} ${origins.length === 1 ? 'it' : 'them'})`;
  const disputing = keys('disputes');
  if (disputing.length) parts.push(`disputed by ${list(disputing)}`);
  const evidence = keys('evidence');
  parts.push(evidence.length ? `independent evidence in ${list(evidence)}` : 'no independent evidence');
  return `${parts.join('; ')}.`;
}

function nextStep(claim, steps, m) {
  const stating = [...new Set(steps.filter((s) => STATING.has(s.role)).map((s) => s.id))];
  const origin = steps.find((s) => s.role === 'origin')?.id ?? stating[0];
  const evidence = [...new Set(steps.filter((s) => s.role === 'evidence').map((s) => s.id))];
  const disputes = [...new Set(steps.filter((s) => s.role === 'disputes').map((s) => s.id))];
  switch (claim.status) {
    case 'contradicted':
      return `Update or withdraw the claim in ${list(stating)}; ${list(evidence)} reports a result against it.`;
    case 'unverified':
      return `Test under the conditions the claim states and link the result to ${origin}.${m?.basis !== 'unknown' && m ? ` Current evidence (${m.key}) is partial.` : ''}`;
    case 'disputed':
      return `Resolve the disagreement between ${origin} and ${list(disputes)}, then measure it.`;
    case 'unsupported':
      return `Measure or test this and link the result to ${origin}, or label it as an estimate.`;
    default:
      return `No action needed. Keep ${list(evidence)} linked to ${origin}.`;
  }
}

// How a step relates to the rest of the claim. Citations come from the engine (a written reference, or a
// Jira link to an older issue); everything else is only grouped by similar wording.
function relations(step, steps, byKey) {
  const others = [...new Set(steps.map((s) => s.id))].filter((k) => k !== step.id);
  const cited = step.cites ? step.cites.split(', ') : [];
  if (cited.length) {
    return connectionOf(step.id, cited, byKey).filter((c) => c.kind !== 'inferred');
  }
  return connectionOf(step.id, others, byKey);
}

function finding(claim, byKey, sources) {
  const claimed = quantities(claim.text).length === 1 ? quantities(claim.text)[0] : null;
  const m = contributingMeasurement(claim);
  const steps = claim.provenance;
  const stating = steps.filter((s) => STATING.has(s.role)).map((s) => ({ key: s.id, ...certaintyOf(s) }));
  const top = stating.reduce((a, s) => (RANK[s.level] > RANK[a?.level ?? 'low'] ? s : a), stating[0]);

  const graph = steps.map((s) => {
    const base = { key: s.id, role: s.role, kind: s.kind, title: s.title, certainty: certaintyOf(s), source: sources?.(s.id) ?? null, relations: relations(s, steps, byKey) };
    if (s.role !== 'evidence') return { ...base, quote: s.quote };
    // The engine quotes the statement it used and only ties a limitation to the claim when it is about it.
    const limit = /^Limit: "(.+)"$/.exec(s.note ?? '')?.[1] ?? null;
    const used = (claim.basis ?? []).filter((b) => b.key === s.id);
    return {
      ...base,
      quote: used.length ? s.quote : null,
      measurementBasis: used.some((b) => b.decides) ? 'exact' : used.length ? 'qualified' : 'unknown',
      reason: s.reason ?? used[0]?.reason ?? null,
      limitation: limit,
      otherNote: otherNotes(byKey[s.id], limit)[0] ?? null,
    };
  });

  return {
    id: claim.id,
    status: claim.status,
    label: STATUS_LABEL[claim.status] ?? claim.status,
    priority: PRIORITY[claim.status] ?? 9,
    text: claim.text,
    confidence: {
      level: top?.level ?? 'medium',
      cue: top?.cue ?? null,
      escalated: steps.some((s) => s.role === 'strengthens'),
      ladder: stating,
    },
    evidence: { level: claim.dimensions?.empirical?.level ?? 'low', note: claim.dimensions?.empirical?.note ?? '' },
    // Echo's central signal: confident wording without matching evidence.
    gap: (top?.level === 'high' || steps.some((s) => s.role === 'strengthens')) && claim.status !== 'supported',
    sources: sourcesText(steps),
    measurement: m,
    comparison: comparison(claim, claimed, m),
    nextStep: nextStep(claim, steps, m),
    negative: Boolean(claim.negative),
    // Candidates the engine looked at and rejected, with why (e.g. a different scope or statistic).
    considered: claim.considered ?? [],
    graph,
  };
}

export function buildView(audit, issues, { sources = null } = {}) {
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const findings = audit.claims.map((c) => finding(c, byKey, sources)).sort((a, b) => a.priority - b.priority || Number(b.gap) - Number(a.gap) || b.graph.length - a.graph.length);
  const supported = findings.filter((f) => f.status === 'supported').length;
  return {
    overview: {
      issues: audit.stats.issues,
      claims: findings.length,
      attention: findings.length - supported,
      supported,
      confidentUnproven: findings.filter((f) => f.gap).length,
    },
    findings,
    targets: audit.targets ?? [],
    negated: (audit.negated ?? []).map((n) => ({ keys: n.keys, text: n.text })),
  };
}
