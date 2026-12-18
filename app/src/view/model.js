// Display model for the audit UI, derived only from the audit result and the issues it was built from.
// Presentation only: statuses and verdicts come from the frozen engine and are never changed here.
import { profile, quantities, sentences } from '../engine/text.js';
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

// Sentences (with the issue key) that contain a number in the given unit.
function measuredSentences(issue, unit) {
  return sentences(`${issue?.summary ?? ''}\n${issue?.description ?? ''}`)
    .filter((s) => !/^synthetic sample/i.test(s))
    .flatMap((s) => quantities(s).filter((q) => q.unit === unit).map((q) => ({ key: issue.key, sentence: s, value: q.value, unit })));
}

const conflicts = (a, b) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));

// The measurement behind the verdict. Exact when the engine's note names it; otherwise only when exactly one
// sentence in the evidence issues fits the claim on unit, metric, statistic, scope and subject. Never a guess.
export function contributingMeasurement(claim, byKey, claimed) {
  const note = claim.dimensions?.empirical?.note ?? '';
  const failure = /^([A-Z][A-Z0-9_]+-\d+) reports: "(.+)"$/.exec(note);
  if (failure) return { basis: 'exact', failure: true, key: failure[1], sentence: failure[2] };
  const quoted = /([A-Z][A-Z0-9_]+-\d+) measured ([\d,.]+) (\w+) \("([^"]+)"\)/.exec(note);
  if (quoted) return { basis: 'exact', key: quoted[1], value: Number(quoted[2].replace(/,/g, '')), unit: quoted[3], sentence: quoted[4] };
  const named = /([A-Z][A-Z0-9_]+-\d+) measured (?:exactly )?([\d,.]+) (\w+)/.exec(note);
  if (named) {
    const value = Number(named[2].replace(/,/g, ''));
    const hits = measuredSentences(byKey[named[1]], named[3]).filter((m) => m.value === value);
    if (hits.length === 1) return { basis: 'exact', ...hits[0] };
  }
  const evidenceKeys = claim.provenance.filter((p) => p.role === 'evidence').map((p) => p.id);
  if (!evidenceKeys.length) return null;
  // No number to match on: the engine's excerpt is shown, labelled as an excerpt, not as the deciding sentence.
  if (!claimed) return { basis: 'excerpt', keys: evidenceKeys };
  const want = profile(claim.text);
  const fits = evidenceKeys
    .flatMap((k) => measuredSentences(byKey[k], claimed.unit))
    .filter((m) => {
      const p = profile(m.sentence);
      return !conflicts(want.metrics, p.metrics) && !conflicts(want.stats, p.stats) && !conflicts(want.scopes, p.scopes) && [...want.subject].some((t) => p.subject.has(t));
    });
  if (fits.length === 1) return { basis: 'matched', ...fits[0] };
  return { basis: 'unknown', keys: evidenceKeys, reason: fits.length ? 'several measurements fit equally well' : 'no single sentence fits the claim' };
}

// Claimed vs measured, worded by the engine's verdict: a lower test load is missing evidence, not a contradiction.
function comparison(claim, claimed, m) {
  if (!claimed || !m || !['exact', 'matched'].includes(m.basis) || m.failure || m.unit !== claimed.unit) return null;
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
  const m = contributingMeasurement(claim, byKey, claimed);
  const steps = claim.provenance;
  const stating = steps.filter((s) => STATING.has(s.role)).map((s) => ({ key: s.id, ...certaintyOf(s) }));
  const top = stating.reduce((a, s) => (RANK[s.level] > RANK[a?.level ?? 'low'] ? s : a), stating[0]);
  const claimUnitOrMetric = (text) => (claimed && quantities(text).some((q) => q.unit === claimed.unit)) || profile(text).metrics.some((x) => profile(claim.text).metrics.includes(x));

  const graph = steps.map((s) => {
    const base = { key: s.id, role: s.role, kind: s.kind, title: s.title, certainty: certaintyOf(s), source: sources?.(s.id) ?? null, relations: relations(s, steps, byKey) };
    if (s.role !== 'evidence') return { ...base, quote: s.quote };
    const limit = /^Limit: "(.+)"$/.exec(s.note ?? '')?.[1];
    const relevant = limit && claimUnitOrMetric(limit);
    const own = m && ['exact', 'matched'].includes(m.basis) && m.key === s.id;
    const excerpt = m?.basis === 'excerpt';
    return {
      ...base,
      quote: own ? m.sentence : excerpt ? s.quote : null,
      measurementBasis: own ? m.basis : excerpt ? 'excerpt' : 'unknown',
      limitation: relevant ? limit : null,
      otherNote: limit && !relevant ? limit : null,
      engineQuote: s.quote,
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
