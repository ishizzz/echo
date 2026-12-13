// Stage 2: group assertions about the same thing, then attach evidence to those groups.

// Text alone must be this similar to match; with a link, reference or matching number, it can be weaker.
export const STRONG = 0.45;
export const WEAK = 0.2;
// Two numbers in the same unit count as the same claim when within 25% of each other.
const MAGNITUDE_RATIO = 1.25;

// Rare words carry more weight than common ones, measured over the token sets being compared.
export function buildIdf(sets) {
  const df = new Map();
  for (const set of sets) for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
  const n = sets.length;
  return (t) => Math.log(1 + n / (df.get(t) ?? 1));
}

// Average of weighted overlap and weighted Jaccard. Without idf, every word weighs 1.
export function similarity(a, b, idf = () => 1) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  let wa = 0;
  let wb = 0;
  for (const t of a) {
    wa += idf(t);
    if (b.has(t)) shared += idf(t);
  }
  for (const t of b) wb += idf(t);
  return (shared / Math.min(wa, wb) + shared / (wa + wb - shared)) / 2;
}

const sameMagnitude = (qa, qb) =>
  qa.some((a) =>
    qb.some((b) => a.unit === b.unit && a.value > 0 && b.value > 0 && Math.max(a.value, b.value) / Math.min(a.value, b.value) <= MAGNITUDE_RATIO)
  );
// A measurement in a unit the assertion uses, about the same subject ("ingest", not "dashboard").
const measuresSubject = (a, measurements) =>
  measurements.some(
    (m) => a.quantities.some((q) => q.unit === m.unit) && [...m.profile.subject].some((t) => a.profile.subject.has(t))
  );

// True when one issue references the other in text or through a Jira link.
export function connected(keyA, keyB, byKey, refsA = [], refsB = []) {
  if (refsA.includes(keyB) || refsB.includes(keyA)) return true;
  const linksTo = (from, to) => (byKey[from]?.links ?? []).some((l) => l.key === to);
  return linksTo(keyA, keyB) || linksTo(keyB, keyA);
}

// Strong text similarity matches on its own. Weaker similarity needs a corroborating signal.
const matches = (sim, signal) => sim >= STRONG || (sim >= WEAK && signal);

export function clusterAssertions(assertions, byKey, idf) {
  const n = assertions.length;
  const edges = [];

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const a = assertions[i];
      const b = assertions[j];
      const sim = similarity(a.tokens, b.tokens, idf);
      if (sim < WEAK) continue;
      const linked = a.key !== b.key && connected(a.key, b.key, byKey, a.refs, b.refs);
      const magnitude = sameMagnitude(a.quantities, b.quantities);
      if (!matches(sim, linked || magnitude)) continue;
      edges.push({ i, j, score: sim + (linked ? 0.3 : 0) + (magnitude ? 0.2 : 0) });
    }
  }

  // Average linkage: two groups merge only if at least half of the pairs between them match.
  // This stops one shared claim from chaining unrelated topics into a single group.
  // Link counts between groups are kept up to date on merge, so each check is a lookup.
  const groupOf = assertions.map((_, i) => i);
  const members = assertions.map((_, i) => [i]);
  const between = assertions.map(() => new Map());
  for (const { i, j } of edges) {
    between[i].set(j, 1);
    between[j].set(i, 1);
  }

  edges.sort((x, y) => y.score - x.score);
  for (const { i, j } of edges) {
    const ga = groupOf[i];
    const gb = groupOf[j];
    if (ga === gb) continue;
    const [small, big] = members[ga].length <= members[gb].length ? [ga, gb] : [gb, ga];
    if (between[small].get(big) * 2 < members[small].length * members[big].length) continue;

    for (const m of members[small]) groupOf[m] = big;
    members[big].push(...members[small]);
    members[small] = [];
    between[big].delete(small);
    for (const [other, count] of between[small]) {
      if (other === big) continue;
      between[big].set(other, (between[big].get(other) ?? 0) + count);
      between[other].delete(small);
      between[other].set(big, (between[other].get(big) ?? 0) + count);
    }
    between[small].clear();
  }

  return members.filter((g) => g.length).map((g) => ({ assertions: g.map((i) => assertions[i]), evidence: [] }));
}

export function attachEvidence(clusters, evidence, byKey, idf) {
  for (const ev of evidence) {
    for (const cluster of clusters) {
      const fits = cluster.assertions.some((a) => {
        const sim = similarity(a.tokens, ev.tokens, idf);
        const signal = connected(a.key, ev.key, byKey, a.refs, ev.refs) || measuresSubject(a, ev.measurements);
        return matches(sim, signal);
      });
      if (fits) cluster.evidence.push(ev);
    }
  }
  return clusters;
}
