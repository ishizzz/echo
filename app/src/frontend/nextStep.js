// Deterministic next step for a claim, from its status and provenance. No model involved.
const ids = (claim, roles) => [...new Set(claim.provenance.filter((p) => roles.includes(p.role)).map((p) => p.id))];
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');

export function nextStep(claim) {
  const sources = ids(claim, ['origin', 'repeats', 'strengthens']);
  const origin = ids(claim, ['origin'])[0] ?? sources[0];
  const evidence = ids(claim, ['evidence']);
  const disputes = ids(claim, ['disputes']);
  const repeats = sources.length - 1;
  const echo = repeats > 0 ? ` Until then, treat ${list(sources.filter((s) => s !== origin))} as repeating ${origin}, not confirming it.` : '';
  switch (claim.status) {
    case 'contradicted':
      return `Update or withdraw the claim in ${list(sources)}: ${list(evidence)} reports a result against it.`;
    case 'unverified':
      return `Re-test under the conditions the claim states and link the result to ${origin}. Current evidence (${list(evidence)}) is partial.${echo}`;
    case 'disputed':
      return `Resolve the disagreement between ${origin} and ${list(disputes)}, then measure it and link the result.`;
    case 'unsupported':
      return `Measure or test this and link the result to ${origin}, or mark it as an estimate.${echo}`;
    default:
      return `No action needed. Keep ${list(evidence)} linked to ${origin} as the evidence.`;
  }
}
