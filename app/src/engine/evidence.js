// Stage 4: compare what was claimed with what was measured.

const fmt = (n) => n.toLocaleString('en-US');

// The strongest number claimed per unit, e.g. { users: 50000 }.
function claimedQuantities(assertions) {
  const out = {};
  for (const a of assertions) for (const q of a.quantities) out[q.unit] = Math.max(out[q.unit] ?? 0, q.value);
  return out;
}

export function evaluateEvidence(cluster) {
  const { assertions, evidence } = cluster;
  if (!evidence.length) {
    return { status: 'unsupported', level: 'low', note: 'No test, measurement or report found for this claim.' };
  }

  const failure = evidence.find((e) => e.failures.length);
  if (failure) {
    return {
      status: 'contradicted',
      level: 'contradicts',
      note: `${failure.key} reports: "${failure.failures.at(-1)}"`,
      evidenceKey: failure.key,
    };
  }

  // Compare claimed numbers with measured numbers in the same unit.
  const claimed = claimedQuantities(assertions);
  for (const [unit, value] of Object.entries(claimed)) {
    const measured = evidence.flatMap((e) => e.measurements.filter((m) => m.unit === unit).map((m) => ({ ...m, key: e.key })));
    if (!measured.length) {
      return {
        status: 'unverified',
        level: 'low',
        note: `Claims ${fmt(value)} ${unit}, but no evidence measures ${unit}.`,
      };
    }
    const best = measured.reduce((a, b) => (b.value > a.value ? b : a));
    if (best.value < value) {
      const pct = Math.round((best.value / value) * 100);
      return {
        status: 'unverified',
        level: 'partial',
        note: `${best.key} measured ${fmt(best.value)} ${unit}, ${pct}% of the claimed ${fmt(value)}. Nothing measured at ${fmt(value)}.`,
        evidenceKey: best.key,
        coverage: pct,
      };
    }
  }

  const keys = evidence.map((e) => e.key).join(', ');
  const passes = evidence.flatMap((e) => e.passes);
  return {
    status: 'supported',
    level: 'high',
    note: passes.length ? `${keys}: "${passes[0]}"` : `Measured in ${keys} with no failures reported.`,
  };
}
