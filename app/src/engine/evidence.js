// Stage 4: compare what was claimed with what was measured.
import { tokens } from './text.js';

const fmt = (n) => n.toLocaleString('en-US');

// The strictest claim per unit and direction: the biggest "at least", the smallest "at most".
// At the same value, a strict bound ("more than 5k") is stricter than an inclusive one ("at least 5k").
function claimedQuantities(assertions) {
  const out = {};
  for (const a of assertions) {
    for (const q of a.quantities) {
      const id = `${q.unit}:${q.bound}`;
      const prev = out[id];
      const tighter = q.bound === 'min' ? q.value > prev?.value : q.value < prev?.value;
      if (!prev || tighter || (q.value === prev.value && q.strict && !prev.strict)) {
        out[id] = { unit: q.unit, bound: q.bound, strict: q.strict, value: q.value };
      }
    }
  }
  return Object.values(out);
}

const phrase = ({ bound, strict, value, unit }) =>
  `${{ min: strict ? 'more than' : 'at least', max: strict ? 'under' : 'at most' }[bound]} ${fmt(value)} ${unit}`;

// Checks one claimed number against the evidence. Returns supported, partial, violated or unmeasured.
function checkQuantity(claim, evidence) {
  const { unit, bound, strict, value } = claim;
  const measured = evidence.flatMap((e) => e.measurements.filter((m) => m.unit === unit).map((m) => ({ ...m, key: e.key })));
  if (!measured.length) return { result: 'unmeasured', note: `Claims ${phrase(claim)}, but no evidence measures ${unit}.` };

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

export function evaluateEvidence(cluster) {
  const { assertions, evidence } = cluster;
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
  const checks = claimedQuantities(assertions).map((q) => checkQuantity(q, evidence));
  const violated = checks.find((c) => c.result === 'violated');
  if (violated) return { status: 'contradicted', level: 'contradicts', note: violated.note, evidenceKey: violated.key };

  const gaps = checks.filter((c) => c.result === 'partial' || c.result === 'unmeasured');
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
