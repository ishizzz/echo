// Says how each provenance step is connected to the rest of the claim: an explicit Jira link, a written
// issue-key mention, or only inferred from similar wording. Presentation only; verdicts are unchanged.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const linked = (a, b, byKey) => (byKey[a]?.links ?? []).some((l) => l.key === b) || (byKey[b]?.links ?? []).some((l) => l.key === a);
const mentions = (a, b, byKey) => new RegExp(`\\b${escape(b)}\\b`).test(`${byKey[a]?.summary ?? ''}\n${byKey[a]?.description ?? ''}`);

export function connectionOf(id, others, byKey) {
  const links = others.filter((o) => o !== id && linked(id, o, byKey));
  const refs = others.filter((o) => o !== id && !links.includes(o) && (mentions(id, o, byKey) || mentions(o, id, byKey)));
  const parts = [];
  if (links.length) parts.push({ kind: 'link', keys: links });
  if (refs.length) parts.push({ kind: 'mention', keys: refs });
  return parts.length ? parts : [{ kind: 'inferred', keys: [] }];
}

export function annotateConnections(audit, issues) {
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  for (const claim of audit.claims) {
    const ids = [...new Set(claim.provenance.map((p) => p.id))];
    for (const step of claim.provenance) step.connection = ids.length > 1 ? connectionOf(step.id, ids, byKey) : [];
  }
  return audit;
}
