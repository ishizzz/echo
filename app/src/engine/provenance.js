// Stage 3: work out who said it first, and who is only repeating it.
import { CERTAINTY_RANK } from './text.js';
import { connected } from './match.js';

const keyNumber = (key) => Number(key.split('-').pop());

// Earlier issues sort first: by created time, then by issue number.
const byAge = (byKey) => (a, b) =>
  (byKey[a]?.created ?? '').localeCompare(byKey[b]?.created ?? '') || keyNumber(a) - keyNumber(b);

export function traceProvenance(cluster, byKey) {
  const members = [...new Set(cluster.assertions.map((a) => a.key))].sort(byAge(byKey));
  const refsOf = (key) => cluster.assertions.find((a) => a.key === key)?.refs ?? [];

  // A cites B if it references B, or is linked to B and is newer.
  const cites = {};
  for (const a of members) {
    cites[a] = members.filter(
      (b) => b !== a && (refsOf(a).includes(b) || (connected(a, b, byKey) && members.indexOf(b) < members.indexOf(a)))
    );
  }

  // Strongest wording each issue uses for this claim.
  const strongest = {};
  for (const a of cluster.assertions) {
    if (!strongest[a.key] || CERTAINTY_RANK[a.certainty.level] > CERTAINTY_RANK[strongest[a.key].certainty.level]) {
      strongest[a.key] = a;
    }
  }

  const steps = members.map((key) => {
    const cited = cites[key];
    const rank = CERTAINTY_RANK[strongest[key].certainty.level];
    const role = !cited.length
      ? 'origin'
      : rank > Math.max(...cited.map((c) => CERTAINTY_RANK[strongest[c].certainty.level]))
        ? 'strengthens'
        : 'repeats';
    return { key, role, cites: cited, assertion: strongest[key] };
  });

  // Follow citations back to the issues that started the claim.
  const rootsOf = (key, seen = new Set()) => {
    if (seen.has(key)) return [];
    seen.add(key);
    return cites[key].length ? cites[key].flatMap((c) => rootsOf(c, seen)) : [key];
  };
  const origins = members.filter((k) => !cites[k].length);
  const derived = members.filter((k) => cites[k].length);

  return { steps, origins, derived, rootsOf };
}
