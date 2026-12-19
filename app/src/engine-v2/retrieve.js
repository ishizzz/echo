// v2 stage 2: project-wide retrieval. Finds candidate evidence statements for a claim from signals only:
// a citation or Jira link, a shared subject word, a shared unit, or similar wording. Being a candidate proves
// nothing; qualify.js decides whether a candidate is actually evidence for the claim.
import { connected, similarity, WEAK } from '../engine/match.js';

export function retrieve(assertions, evidence, byKey, idf) {
  const claimKeys = new Set(assertions.map((a) => a.key));
  const subject = new Set(assertions.flatMap((a) => [...a.profile.subject]));
  const units = new Set(assertions.flatMap((a) => a.quantities.map((q) => q.unit)));
  const candidates = [];
  for (const ev of evidence) {
    const linked = assertions.some((a) => a.key !== ev.key && connected(a.key, ev.key, byKey, a.refs, ev.refs));
    const claimCites = assertions.some((a) => (a.refs ?? []).includes(ev.key));
    for (const s of ev.statements) {
      const signals = [];
      if (s.refs.some((r) => claimKeys.has(r))) signals.push('cites the claim');
      else if (linked) signals.push('linked issue');
      const shared = [...s.profile.subject].filter((t) => subject.has(t));
      if (shared.length) signals.push(`shared subject: ${shared.join(', ')}`);
      if (s.quantities.some((q) => units.has(q.unit))) signals.push('same unit');
      if (assertions.some((a) => similarity(a.tokens, s.tokens, idf) >= WEAK)) signals.push('similar wording');
      if (claimCites) signals.push('cited by the claim');
      if (signals.length) candidates.push({ statement: s, signals, shared, claimCites, linked: linked || claimCites || signals[0] === 'cites the claim' });
    }
  }
  return candidates;
}
