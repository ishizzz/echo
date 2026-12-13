// Stage 2: group assertions about the same thing, then attach evidence to those groups.

export const THRESHOLD = 0.35;
const UNIT_BONUS = 0.2;
const LINK_BONUS = 0.3;

// Average of overlap and Jaccard: tolerant of short claims, but penalizes loose matches.
export function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared += 1;
  return (shared / Math.min(a.size, b.size) + shared / (a.size + b.size - shared)) / 2;
}

const units = (qs) => new Set(qs.map((q) => q.unit));
const shareUnit = (a, b) => [...units(a)].some((u) => units(b).has(u));

// True when one issue references the other in text or through a Jira link.
export function connected(keyA, keyB, byKey, refsA = [], refsB = []) {
  if (refsA.includes(keyB) || refsB.includes(keyA)) return true;
  return (byKey[keyA]?.links ?? []).some((l) => l.key === keyB);
}

// Links only count when the text already overlaps, so a link alone never merges unrelated claims.
function score(sim, sameUnit, linked) {
  return sim + (sameUnit ? UNIT_BONUS : 0) + (linked && sim >= 0.1 ? LINK_BONUS : 0);
}

export function clusterAssertions(assertions, byKey) {
  const parent = assertions.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));

  for (let i = 0; i < assertions.length; i += 1) {
    for (let j = i + 1; j < assertions.length; j += 1) {
      const a = assertions[i];
      const b = assertions[j];
      const s = score(
        similarity(a.tokens, b.tokens),
        shareUnit(a.quantities, b.quantities),
        a.key !== b.key && connected(a.key, b.key, byKey, a.refs, b.refs)
      );
      if (s >= THRESHOLD) parent[find(i)] = find(j);
    }
  }

  const groups = {};
  assertions.forEach((a, i) => (groups[find(i)] ??= []).push(a));
  return Object.values(groups).map((members) => ({ assertions: members, evidence: [] }));
}

export function attachEvidence(clusters, evidence, byKey) {
  for (const ev of evidence) {
    for (const cluster of clusters) {
      const best = Math.max(
        ...cluster.assertions.map((a) =>
          score(similarity(a.tokens, ev.tokens), shareUnit(a.quantities, ev.measurements), connected(a.key, ev.key, byKey, a.refs, ev.refs))
        )
      );
      if (best >= THRESHOLD) cluster.evidence.push(ev);
    }
  }
  return clusters;
}
