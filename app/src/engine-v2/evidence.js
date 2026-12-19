// v2 stage 4: verdicts from qualified evidence only. Every verdict carries its basis: the exact statements
// used, their issues, and why each qualified, so nothing downstream has to guess.
import { impliedBound } from '../engine/text.js';

const fmt = (n) => n.toLocaleString('en-US');
const phrase = ({ bound, strict, value, unit }) =>
  `${{ min: strict ? 'more than' : 'at least', max: strict ? 'under' : 'at most' }[bound]} ${fmt(value)} ${unit}`;
// Capacity units: a lower test load means "not tested that high", never "fails". Percentages are observed
// rates, so a lower measured rate misses an "at least" claim.
const RATE_UNITS = new Set(['percent']);

// The strictest claimed number per unit and direction (as in v1).
// A failure counts against a claim unless it is a breached limit on a metric the claim does not state.
export const failsFor = (units, statement) =>
  statement.outcome === 'fail' && (!statement.failOn || !units.length || statement.failOn.some((u) => units.includes(u)));

export function claimedQuantities(assertions) {
  const out = {};
  for (const a of assertions) {
    for (const raw of a.quantities) {
      const q = raw.bound ? raw : { ...raw, bound: impliedBound(raw.unit, a.text) };
      const id = `${q.unit}:${q.bound}`;
      const prev = out[id];
      const tighter = q.bound === 'min' ? q.value > prev?.value : q.value < prev?.value;
      if (!prev || tighter || (q.value === prev.value && q.strict && !prev.strict)) out[id] = { unit: q.unit, bound: q.bound, strict: q.strict, value: q.value };
    }
  }
  return Object.values(out);
}

const item = (q, used, extra = {}) => ({
  key: used.statement.key,
  statement: used.statement.text,
  outcome: used.statement.outcome,
  reason: used.reason,
  ...extra,
});

// Compares one claimed number with the qualified measurements in its unit.
function checkQuantity(claim, measurements) {
  const readings = measurements.flatMap((m) => m.statement.quantities.filter((q) => q.unit === claim.unit).map((q) => ({ value: q.value, used: m })));
  if (!readings.length) return { result: 'unmeasured', note: `Claims ${phrase(claim)}, but no qualified evidence measures ${claim.unit}.`, basis: [] };
  const all = readings.map((r) => item(claim, r.used, { value: r.value, unit: claim.unit }));
  const within = (v) => (claim.bound === 'min' ? (claim.strict ? v > claim.value : v >= claim.value) : claim.strict ? v < claim.value : v <= claim.value);
  const pass = readings.filter((r) => within(r.value));
  const miss = readings.filter((r) => !within(r.value));
  const decide = (r, result, note) => ({ result, note, basis: all.map((b) => ({ ...b, decides: b.statement === r.used.statement.text && b.value === r.value })) });

  if (claim.bound === 'max') {
    if (!miss.length) {
      const worst = pass.reduce((a, b) => (b.value > a.value ? b : a));
      return decide(worst, 'supported', `${worst.used.statement.key} measured ${fmt(worst.value)} ${claim.unit}, within ${phrase(claim)}.`);
    }
    const worst = miss.reduce((a, b) => (b.value > a.value ? b : a));
    return decide(worst, 'violated', `${worst.used.statement.key} measured ${fmt(worst.value)} ${claim.unit}, outside ${phrase(claim)}.`);
  }
  // "At least": the best reading must reach it. For a rate, a lower observed value is a miss.
  if (pass.length && (!miss.length || !RATE_UNITS.has(claim.unit))) {
    const best = pass.reduce((a, b) => (b.value > a.value ? b : a));
    return decide(best, 'supported', `${best.used.statement.key} measured ${fmt(best.value)} ${claim.unit}, meeting ${phrase(claim)}.`);
  }
  const best = miss.reduce((a, b) => (b.value > a.value ? b : a));
  if (RATE_UNITS.has(claim.unit)) {
    return decide(best, 'violated', `${best.used.statement.key} measured ${fmt(best.value)}%, below the claimed ${phrase(claim)}.`);
  }
  return decide(
    best,
    'partial',
    `${best.used.statement.key} measured ${fmt(best.value)} ${claim.unit}; ${fmt(claim.value)} ${claim.unit} was not tested. Not a contradiction, but not verified.`
  );
}

export function evaluateEvidence({ assertions, qualified, rejected }) {
  const basisOf = (list, decides) => list.map((q) => ({ ...item(null, q), decides }));
  const nearest = rejected[0];
  const units = [...new Set(claimedQuantities(assertions).map((q) => q.unit))];
  const outOfScope = rejected.filter((r) => r.outOfScope);
  if (!qualified.length && outOfScope.length) {
    const r = outOfScope[0];
    return { status: 'unverified', level: 'low', note: `${r.statement.key} ${r.reason}: "${r.statement.text}"`, basis: basisOf([r], false) };
  }
  if (!qualified.length) {
    const why = nearest ? ` ${nearest.statement.key} was considered but ${nearest.reason}: "${nearest.statement.text}"` : '';
    return { status: 'unsupported', level: 'low', note: `No qualified test, measurement or report for this claim.${why}`, basis: [] };
  }

  const negative = qualified.filter((q) => q.use === 'negative-test');
  if (negative.length) {
    const failed = negative.find((q) => failsFor(units, q.statement));
    if (failed) return { status: 'contradicted', level: 'contradicts', note: `${failed.statement.key} reports: "${failed.statement.text}"`, basis: basisOf([failed], true) };
    const p = negative[0];
    return { status: 'supported', level: 'high', note: `${p.statement.key} tests this directly: "${p.statement.text}"`, basis: basisOf(negative, true) };
  }

  // A relevant failure contradicts, even when other runs passed (mixed results are not support).
  const failure = qualified.findLast((q) => failsFor(units, q.statement));
  if (failure) {
    return { status: 'contradicted', level: 'contradicts', note: `${failure.statement.key} reports: "${failure.statement.text}"`, basis: basisOf([failure], true) };
  }

  const measurements = qualified.filter((q) => q.use === 'measurement');
  const checks = claimedQuantities(assertions).map((c) => checkQuantity(c, measurements));
  const violated = checks.find((c) => c.result === 'violated');
  if (violated) return { status: 'contradicted', level: 'contradicts', note: violated.note, basis: violated.basis };

  const retried = qualified.find((q) => q.statement.outcome === 'recovered');
  // A run that breached its limit on another metric neither contradicts this claim nor supports it.
  const breached = qualified.find((q) => q.statement.outcome === 'fail' && !failsFor(units, q.statement));
  const gaps = checks.filter((c) => c.result !== 'supported');
  if (gaps.length || retried || breached) {
    const notes = gaps.map((g) => g.note);
    if (retried) notes.push(`${retried.statement.key} reports a failure that was retried: "${retried.statement.text}"`);
    if (breached) notes.push(`${breached.statement.key} breached an acceptance limit in the same run, so it cannot verify the claim: "${breached.statement.text}"`);
    return {
      status: 'unverified',
      level: gaps.some((g) => g.result === 'partial') ? 'partial' : 'low',
      note: notes.join(' '),
      basis: [...gaps.flatMap((g) => g.basis), ...(retried ? basisOf([retried], true) : []), ...(breached ? basisOf([breached], true) : [])],
    };
  }

  if (checks.length) {
    return { status: 'supported', level: 'high', note: checks.map((c) => c.note).join(' '), basis: checks.flatMap((c) => c.basis) };
  }
  // No numbers in the claim: only an explicit pass about it, or the report the claim itself cites, supports it.
  const passes = qualified.filter((q) => q.statement.outcome === 'pass');
  if (passes.length) return { status: 'supported', level: 'high', note: `${passes[0].statement.key}: "${passes[0].statement.text}"`, basis: basisOf(passes, true) };
  const cited = qualified.filter((q) => q.use === 'cited-result');
  if (cited.length) {
    return { status: 'supported', level: 'high', note: `The claim cites ${cited[0].statement.key}, which reports results and no failures: "${cited[0].statement.text}"`, basis: basisOf(cited, true) };
  }
  return { status: 'unverified', level: 'low', note: 'Related evidence was found, but none reports a clear pass or failure for this claim.', basis: basisOf(qualified, false) };
}
