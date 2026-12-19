// Display model for the audit UI, derived only from the audit result and the issues it was built from.
// Presentation only: statuses, verdicts and deciding evidence come from the engine and are never changed here.
import { isUntested, quantities, sentences } from '../engine/text.js';
import { connectionOf } from '../ai/relations.js';

export const PRIORITY = { contradicted: 0, disputed: 1, unverified: 3, unsupported: 4, supported: 5 };
// Display order: contradicted, disputed, then anything stated confidently without matching evidence, then
// the rest. Order only; verdicts are unchanged.
const tier = (status, gap) => (status === 'contradicted' || status === 'disputed' || status === 'supported' || !gap ? (PRIORITY[status] ?? 9) : 2);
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
    supported: claimed.bound === 'min' ? `Measured ${fmt(m.value)} ${u}, meets the claimed threshold.` : `Measured ${fmt(m.value)} ${u}, within the claimed limit.`,
    contradicted: `Measured ${fmt(m.value)} ${u}, outside the claimed limit.`,
    unverified: within
      ? `Measured ${fmt(m.value)} ${u}, but the evidence is partial.`
      : `Tested only at ${fmt(m.value)} ${u}. ${fmt(claimed.value)} ${u} was not tested: insufficient evidence, not a contradiction.`,
  }[claim.status];
  if (!reading) return null;
  return { claimed: { value: claimed.value, bound: claimed.bound }, measured: { value: m.value, key: m.key }, unit: u, insufficient: claim.status === 'unverified' && !within, reading };
}

// The engine's qualification reasons, reworded for people. The reasoning is unchanged; only stemmed word
// lists ("application, larkspur") and internal phrasing are replaced. The raw reason is kept alongside.
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const SOURCE_LABEL = { 'test description': 'named in its test description', 'issue summary': 'named in its issue summary' };
export function readableReason(reason) {
  if (!reason) return reason;
  let m;
  if ((m = /^its test report says .+ was not part of the test: "(.+)"$/.exec(reason))) return `Its test report says the system in this claim was not part of the test: "${m[1]}"`;
  if ((m = /^measured in a test of something else(?: \(from the [^)]+\))?: "(.+)"$/.exec(reason))) return `Measures a different system: "${m[1]}"`;
  if ((m = /^it is unclear which system was measured: "(.+)"$/.exec(reason))) return `Unclear which system was measured: "${m[1]}"`;
  if (/^about \S+, not /.test(reason) || reason === 'about a different subject') return 'About a different subject than the claim';
  if (reason === 'same unit, but nothing ties it to the claim') return 'Same unit, but nothing ties it to this claim';
  if (reason === 'a result about something only loosely related') return 'A result about something only loosely related';
  if (reason === 'states the opposite (polarity)') return 'States the opposite';
  if (reason === 'from the same test run as the measurement used') return 'From the same test run as the measurement used';
  // Qualified: "same unit (users); subject: platform, nod (from the test description); statistic: p95"
  // A statistic such as p95 describes latency; it says nothing about a count of users or records.
  const unit = /^same unit \(([^)]+)\)/.exec(reason)?.[1];
  const timed = !unit || /^(ms|s|sec|seconds?|minutes?|min|hours?|h)$/i.test(unit);
  const parts = reason.split('; ').filter((part) => timed || !part.startsWith('statistic: ')).map((part) => {
    if ((m = /^same unit \((.+)\)$/.exec(part))) return `measures ${m[1]}`;
    if ((m = /^subject: .+?(?: \(from the (.+)\))?$/.exec(part))) return m[1] ? `same system (${SOURCE_LABEL[m[1]] ?? m[1]})` : 'same system';
    if ((m = /^statistic: (.+)$/.exec(part))) return `statistic ${m[1]}`;
    if ((m = /^scope: (.+)$/.exec(part))) return `scope: ${m[1]}`;
    return part;
  });
  return cap(parts.join(' · '));
}

function sourcesText(steps) {
  const stating = steps.filter((s) => STATING.has(s.role));
  const keys = (role) => [...new Set(steps.filter((s) => s.role === role).map((s) => s.id))];
  const origins = keys('origin');
  const derived = stating.length - origins.length;
  const parts = [`Stated in ${plural(new Set(stating.map((s) => s.id)).size, 'issue')}`];
  if (derived > 0) parts[0] += ` (${plural(origins.length, 'earliest grouped claim')}, ${derived} restate${derived === 1 ? 's' : ''} ${origins.length === 1 ? 'it' : 'them'})`;
  const disputing = keys('disputes');
  if (disputing.length) parts.push(`disputed by ${list(disputing)}`);
  const evidence = keys('evidence');
  parts.push(evidence.length ? `test or measurement evidence in ${list(evidence)}` : 'no test or measurement evidence');
  return `${parts.join('; ')}.`;
}

function nextStep(claim, steps, m, claimed) {
  const stating = [...new Set(steps.filter((s) => STATING.has(s.role)).map((s) => s.id))];
  const origin = steps.find((s) => s.role === 'origin')?.id ?? stating[0];
  const latest = stating.at(-1) ?? origin;
  const evidence = [...new Set(steps.filter((s) => s.role === 'evidence').map((s) => s.id))];
  const disputes = [...new Set(steps.filter((s) => s.role === 'disputes').map((s) => s.id))];
  const target = claimed ? `${claimed.bound === 'max' ? 'at most ' : claimed.bound === 'min' ? 'at least ' : ''}${fmt(claimed.value)} ${unitLabel(claimed.unit, claim.text)}` : null;
  const again = ' Then select Re-audit.';
  switch (claim.status) {
    case 'contradicted':
      return `Update or withdraw the claim in ${list(stating)}: ${list(evidence)} reports a result against it.${again}`;
    case 'unverified':
      return target && m?.value !== undefined
        ? `Run a test that reaches ${target} under the conditions the claim states, record the result in a Jira issue and link it to ${latest}, the latest issue stating the claim. ${m.key} only reached ${fmt(m.value)} ${unitLabel(m.unit, claim.text)}.${again}`
        : `Test the claim under the conditions it states, record the result in a Jira issue and link it to ${latest}, the latest issue stating the claim.${again}`;
    case 'disputed':
      return `Resolve the disagreement between ${origin} and ${list(disputes)}, then record a test or measurement that settles it.${again}`;
    case 'unsupported':
      return `Record a test or measurement for this claim in Jira and link it to ${latest}, the latest issue stating the claim, or reword it as an estimate.${again}`;
    default:
      return `${m?.basis === 'exact' ? m.key : list(evidence)} meets this claim as stated. That covers this claim only, not release readiness or conditions the test did not include. Re-audit if the claim or the test changes.`;
  }
}

// A validation task the user can paste into a new Jira issue. Echo never creates it itself.
function validationTask(f, steps, m) {
  if (f.status === 'supported') return null;
  const stating = [...new Set(steps.filter((s) => STATING.has(s.role)).map((s) => s.id))];
  const lines = [
    `Claim: "${f.text}"`,
    `Stated in: ${list(stating)}`,
    `Echo verdict: ${f.label}. ${f.evidence.note}`,
    ...(m?.basis === 'exact' ? [`Current evidence: ${m.key}, "${m.sentence}"`] : []),
    `What is needed: ${f.nextStep}`,
    'Acceptance: the result is recorded in this issue, with the system tested, environment, load or input, and outcome, and the issue is linked to the claim.',
  ];
  // "Capacity: verified. Platform scales…" -> "Platform scales…": the label prefix repeats what is being validated.
  const core = f.text.replace(/^[\w ]{1,30}:\s*(?:verified|done|complete|confirmed|tested)\.\s*/i, '').replace(/\.$/, '');
  return { summary: `Validate: ${core.length > 90 ? `${core.slice(0, 87)}...` : core}`, description: lines.join('\n'), target: stating.at(-1) ?? null };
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
      // The measured value, for the one-line summary shown by default.
      value: (({ value, unit } = {}) => (value !== undefined ? `${fmt(value)} ${unitLabel(unit, claim.text)}` : null))(used.find((b) => b.value !== undefined)),
      reason: s.reason ?? used[0]?.reason ?? null,
      reasonText: readableReason(s.reason ?? used[0]?.reason ?? null),
      limitation: limit,
      otherNote: otherNotes(byKey[s.id], limit)[0] ?? null,
    };
  });

  const f = {
    id: claim.id,
    status: claim.status,
    label: STATUS_LABEL[claim.status] ?? claim.status,
    priority: 0,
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
    nextStep: nextStep(claim, steps, m, claimed),
    negative: Boolean(claim.negative),
    // Candidates the engine looked at and rejected, with why (e.g. a different scope or statistic).
    considered: (claim.considered ?? []).map((c) => ({ ...c, reasonText: readableReason(c.reason) })),
    graph,
  };
  f.priority = tier(f.status, f.gap);
  return { ...f, task: validationTask(f, steps, m) };
}

// linkable: the issue keys are real Jira issues on this site (false for the bundled synthetic demo).
export function buildView(audit, issues, { sources = null, linkable = true } = {}) {
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const findings = audit.claims.map((c) => finding(c, byKey, sources)).sort((a, b) => a.priority - b.priority || b.graph.length - a.graph.length);
  const supported = findings.filter((f) => f.status === 'supported').length;
  return {
    linkable,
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
