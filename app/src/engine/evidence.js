// Stage 4: compare what was claimed with what was measured.
import { impliedBound, tokens } from './text.js';

const fmt = (n) => n.toLocaleString('en-US');

// The strictest claim per unit and direction: the biggest "at least", the smallest "at most".
// At the same value, a strict bound ("more than 5k") is stricter than an inclusive one ("at least 5k").
function claimedQuantities(assertions) {
  const out = {};
  for (const a of assertions) {
    for (const raw of a.quantities) {
      // A plain number in a claim ("handles 2,000 rps") is compared in its implied direction.
      const q = raw.bound ? raw : { ...raw, bound: impliedBound(raw.unit, a.text) };
      const id = `${q.unit}:${q.bound}`;
      const prev = out[id];
      const tighter = q.bound === 'min' ? q.value > prev?.value : q.value < prev?.value;
      if (!prev || tighter || (q.value === prev.value && q.strict && !prev.strict)) {
        out[id] = { unit: q.unit, bound: q.bound, strict: q.strict, value: q.value };
      }
    }
  }
  // What the claim is about, from every assertion that uses the unit.
  for (const q of Object.values(out)) {
    const using = assertions.filter((a) => a.quantities.some((x) => x.unit === q.unit));
    q.profile = {
      subject: new Set(using.flatMap((a) => [...a.profile.subject])),
      metrics: [...new Set(using.flatMap((a) => a.profile.metrics))],
      stats: [...new Set(using.flatMap((a) => a.profile.stats))],
      scopes: [...new Set(using.flatMap((a) => a.profile.scopes))],
    };
  }
  return Object.values(out);
}

const phrase = ({ bound, strict, value, unit }) =>
  `${{ min: strict ? 'more than' : 'at least', max: strict ? 'under' : 'at most' }[bound]} ${fmt(value)} ${unit}`;

// Two descriptions conflict only when both are explicit and share nothing ("p95" vs "p50").
const conflicts = (a, b) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));

// Which metric words can describe a number in each unit. A sentence may hold several numbers,
// so "2,000 rps with p95 under 300 ms" is a throughput claim in rps and a latency claim in ms.
const METRIC_UNITS = {
  latency: ['ms'],
  throughput: ['rps', 'records'],
  'error rate': ['percent'],
  cpu: ['percent'],
  memory: ['percent'],
  availability: ['percent'],
  coverage: ['percent'],
};
const metricsFor = (unit, metrics) => metrics.filter((m) => METRIC_UNITS[m]?.includes(unit));

// Measurements that are about the same thing as the claim. Same unit is not enough: the metric,
// statistic and scope must not conflict, and the subject must overlap. A bare reading with no subject
// of its own ("Peak load: 30,000 users") counts only if its issue is linked to or cites the claim.
function comparable(claim, evidence, isLinked) {
  const found = [];
  const rejected = { metric: [], scope: [], subject: [] };
  for (const e of evidence) {
    for (const m of e.measurements.filter((x) => x.unit === claim.unit)) {
      const p = m.profile;
      const item = { ...m, key: e.key };
      const metricConflict = conflicts(metricsFor(claim.unit, claim.profile.metrics), metricsFor(claim.unit, p.metrics));
      if (metricConflict || conflicts(claim.profile.stats, p.stats)) rejected.metric.push(item);
      else if (conflicts(claim.profile.scopes, p.scopes)) rejected.scope.push(item);
      else {
        const shared = [...p.subject].filter((t) => claim.profile.subject.has(t)).length;
        if (shared) found.push({ ...item, score: shared });
        else if (!p.subject.size && isLinked(e)) found.push({ ...item, score: 0.5 });
        else rejected.subject.push(item);
      }
    }
  }
  return { found, rejected };
}

// Compares a claimed bound with a set of measurements of one subject.
function compare(claim, measured) {
  const { unit, bound, strict, value } = claim;
  if (bound === 'min') {
    // "At least X": the best measurement must reach X ("more than X": must pass it).
    const best = measured.reduce((a, b) => (b.value > a.value ? b : a));
    if (strict ? best.value > value : best.value >= value) return { result: 'supported', key: best.key };
    const pct = Math.round((best.value / value) * 100);
    return {
      result: 'partial',
      key: best.key,
      coverage: pct,
      note:
        best.value === value
          ? `${best.key} measured exactly ${fmt(value)} ${unit}, but the claim is ${phrase(claim)}.`
          : `${best.key} measured ${fmt(best.value)} ${unit}, ${pct}% of the claimed ${fmt(value)}. Nothing measured at ${fmt(value)}.`,
    };
  }

  // "At most X": the worst measurement must stay within X ("under X": must stay below it).
  const worst = measured.reduce((a, b) => (b.value > a.value ? b : a));
  if (strict ? worst.value < value : worst.value <= value) return { result: 'supported', key: worst.key };
  return {
    result: 'violated',
    key: worst.key,
    note:
      worst.value === value
        ? `${worst.key} measured exactly ${fmt(value)} ${unit}, but the claim is ${phrase(claim)}.`
        : `${worst.key} measured ${fmt(worst.value)} ${unit}, above the claimed limit of ${fmt(value)} ${unit}.`,
  };
}

const describe = (m) => `${fmt(m.value)} ${m.unit} ("${m.sentence}")`;

// Checks one claimed number. Returns supported, partial, violated, unmeasured or ambiguous.
function checkQuantity(claim, evidence, isLinked) {
  const { found, rejected } = comparable(claim, evidence, isLinked);
  if (!found.length) {
    const { unit } = claim;
    if (rejected.scope.length) {
      const m = rejected.scope[0];
      return {
        result: 'unmeasured',
        note: `${m.key} measured ${describe(m)} in ${m.profile.scopes.join(', ')}, but the claim is about ${claim.profile.scopes.join(', ')}.`,
      };
    }
    if (rejected.metric.length) {
      const m = rejected.metric[0];
      return { result: 'unmeasured', note: `${m.key} measured ${describe(m)}, a different metric from the claim.` };
    }
    if (rejected.subject.length) {
      const m = rejected.subject[0];
      return { result: 'unmeasured', note: `Claims ${phrase(claim)}. ${m.key} measured ${describe(m)}, which is about something else.` };
    }
    return { result: 'unmeasured', note: `Claims ${phrase(claim)}, but no evidence measures ${unit}.` };
  }

  // Keep the closest matches. If they are about different subjects and disagree, the evidence is ambiguous.
  const top = Math.max(...found.map((m) => m.score));
  const groups = Map.groupBy(
    found.filter((m) => m.score === top),
    (m) => [...m.profile.subject].sort().join(' ')
  );
  const results = [...groups.values()].map((ms) => compare(claim, ms));
  if (new Set(results.map((r) => r.result)).size > 1) {
    const sample = [...groups.values()].map((ms) => describe(ms[0])).join(' and ');
    return { result: 'ambiguous', note: `Ambiguous evidence: ${sample} both match the claim, with different results.` };
  }
  return results[0];
}

// A failure only contradicts a claim it is about: it shares a word with the claim,
// or its report references one of the claiming issues.
function relevantFailure(cluster) {
  const claimTokens = new Set(cluster.assertions.flatMap((a) => [...a.tokens]));
  const claimKeys = new Set(cluster.assertions.map((a) => a.key));
  for (const e of cluster.evidence) {
    const cites = e.refs.some((r) => claimKeys.has(r));
    const hit = e.failures.findLast((f) => cites || [...tokens(f)].some((t) => claimTokens.has(t)));
    if (hit) return { key: e.key, sentence: hit };
  }
  return null;
}

export function evaluateEvidence(cluster, byKey = {}) {
  const { assertions, evidence } = cluster;
  const claimKeys = new Set(assertions.map((a) => a.key));
  const isLinked = (e) =>
    e.refs.some((r) => claimKeys.has(r)) ||
    assertions.some((a) => a.refs.includes(e.key)) ||
    (byKey[e.key]?.links ?? []).some((l) => claimKeys.has(l.key));
  if (!evidence.length) {
    return { status: 'unsupported', level: 'low', note: 'No test, measurement or report found for this claim.' };
  }

  const failure = relevantFailure(cluster);
  if (failure) {
    return {
      status: 'contradicted',
      level: 'contradicts',
      note: `${failure.key} reports: "${failure.sentence}"`,
      evidenceKey: failure.key,
    };
  }

  // Check every claimed number. Any violation contradicts; any gap leaves the claim unverified.
  const checks = claimedQuantities(assertions).map((q) => checkQuantity(q, evidence, isLinked));
  const violated = checks.find((c) => c.result === 'violated');
  if (violated) return { status: 'contradicted', level: 'contradicts', note: violated.note, evidenceKey: violated.key };

  const gaps = checks.filter((c) => ['partial', 'unmeasured', 'ambiguous'].includes(c.result));
  if (gaps.length) {
    const partial = gaps.find((c) => c.result === 'partial');
    return {
      status: 'unverified',
      level: partial ? 'partial' : 'low',
      note: gaps.map((g) => g.note).join(' '),
      evidenceKey: partial?.key,
      coverage: partial?.coverage,
    };
  }

  const keys = evidence.map((e) => e.key).join(', ');
  const passes = evidence.flatMap((e) => e.passes);
  const recovered = evidence.flatMap((e) => e.recovered);
  const base = passes.length ? `${keys}: "${passes[0]}"` : `Measured in ${keys} with no failures reported.`;
  return {
    status: 'supported',
    level: 'high',
    note: recovered.length ? `${base} Also noted, not counted as a failure: "${recovered[0]}"` : base,
  };
}
