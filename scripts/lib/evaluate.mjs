// Scores an audit against hand-written gold labels. Pure functions, no I/O.

// A claim the engine neither confirmed nor refuted: no evidence, a dispute only, or not enough evidence.
export const ABSTAIN = new Set(['unsupported', 'unverified', 'disputed', 'missing']);

const ratio = (num, den) => (den ? num / den : null);
const prf = ({ tp, fp, fn }) => ({ tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) });

// Pairs each gold statement with at most one extracted statement: same issue, text contains the gold phrase.
export function alignStatements(gold, statements, keys) {
  const used = new Set();
  const pairs = new Map();
  for (const g of gold) {
    const hit = statements.find(
      (s) => !used.has(s.id) && s.issueKey === keys[g.issue] && s.text.toLowerCase().includes(g.match.toLowerCase())
    );
    if (hit) {
      used.add(hit.id);
      pairs.set(g.id, hit);
    }
  }
  return pairs;
}

export function scoreExtraction(gold, statements, pairs) {
  const kinds = [...new Set([...gold.map((g) => g.kind), ...statements.map((s) => s.kind)])].sort();
  const counts = Object.fromEntries(kinds.map((k) => [k, { tp: 0, fp: 0, fn: 0 }]));
  const matched = new Set();
  for (const g of gold) {
    const s = pairs.get(g.id);
    if (s && s.kind === g.kind) {
      counts[g.kind].tp += 1;
      matched.add(s.id);
    } else counts[g.kind].fn += 1;
  }
  for (const s of statements) if (!matched.has(s.id)) counts[s.kind].fp += 1;

  const total = Object.values(counts).reduce((a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn }), { tp: 0, fp: 0, fn: 0 });
  const assertions = gold.filter((g) => g.kind === 'assertion' && pairs.get(g.id)?.kind === 'assertion');
  const polarityOk = assertions.filter((g) => pairs.get(g.id).polarity === (g.polarity ?? 'affirmed')).length;
  return {
    overall: prf(total),
    byKind: Object.fromEntries(kinds.map((k) => [k, prf(counts[k])])),
    polarity: { correct: polarityOk, total: assertions.length, accuracy: ratio(polarityOk, assertions.length) },
  };
}

function pairCounts(items) {
  const counts = { tp: 0, fp: 0, fn: 0 };
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const sameGold = items[i].gold === items[j].gold;
      const samePred = items[i].pred === items[j].pred;
      if (sameGold && samePred) counts.tp += 1;
      else if (samePred) counts.fp += 1;
      else if (sameGold) counts.fn += 1;
    }
  }
  return prf(counts);
}

// Pairwise grouping scores, two ways:
//   conditional: only gold assertions the engine extracted. Measures grouping on its own,
//     but hides extraction misses (a missed member's pairs simply vanish).
//   endToEnd: every gold assertion and every spurious extracted assertion. A missed member is its
//     own predicted group (its pairs count as misses); a spurious one is its own gold group.
export function scoreGrouping(labels, audit, pairs) {
  const predGroup = new Map();
  audit.claims.forEach((c, i) => c.members.forEach((m) => predGroup.set(m, `c${i}`)));
  (audit.negated ?? []).forEach((n, i) => n.members.forEach((m) => predGroup.set(m, `n${i}`)));

  const gold = labels.claims.flatMap((c, gi) => c.members.map((m) => ({ id: m, gold: `g${gi}`, pred: predGroup.get(pairs.get(m)?.id) })));
  const aligned = new Set([...pairs.values()].map((s) => s.id));
  const spurious = [...predGroup.entries()].filter(([id]) => !aligned.has(id)).map(([id, pred]) => ({ id, gold: `spurious:${id}`, pred }));

  return {
    conditional: pairCounts(gold.filter((g) => g.pred)),
    endToEnd: pairCounts([...gold.map((g) => ({ ...g, pred: g.pred ?? `missed:${g.id}` })), ...spurious]),
  };
}

// The engine's claim for a gold claim: the one holding most of its members.
function findClaim(goldClaim, audit, pairs) {
  const ids = new Set(goldClaim.members.map((m) => pairs.get(m)?.id).filter(Boolean));
  let best = null;
  let bestOverlap = 0;
  for (const c of audit.claims) {
    const overlap = c.members.filter((m) => ids.has(m)).length;
    if (overlap > bestOverlap) [best, bestOverlap] = [c, overlap];
  }
  return best;
}

export function scoreClaims(labels, audit, pairs, keys) {
  const rows = labels.claims.map((g) => {
    const claim = findClaim(g, audit, pairs);
    const status = claim?.status ?? 'missing';
    const roles = Object.entries(g.roles).map(([issue, role]) => {
      const got = claim?.provenance.find((p) => p.id === keys[issue])?.role ?? 'missing';
      return { issue: keys[issue], expected: role, got, ok: got === role };
    });
    return { name: g.name, expected: g.verdict, got: status, ok: status === g.verdict, roles };
  });
  const roles = rows.flatMap((r) => r.roles);
  return {
    rows,
    verdict: { correct: rows.filter((r) => r.ok).length, total: rows.length, accuracy: ratio(rows.filter((r) => r.ok).length, rows.length) },
    provenance: { correct: roles.filter((r) => r.ok).length, total: roles.length, accuracy: ratio(roles.filter((r) => r.ok).length, roles.length) },
    abstention: {
      rate: ratio(rows.filter((r) => ABSTAIN.has(r.got)).length, rows.length),
      expected: ratio(rows.filter((r) => ABSTAIN.has(r.expected)).length, rows.length),
    },
  };
}

export function evaluateScenario(labels, keys, audit) {
  const pairs = alignStatements(labels.statements, audit.statements, keys);
  return {
    extraction: scoreExtraction(labels.statements, audit.statements, pairs),
    grouping: scoreGrouping(labels, audit, pairs),
    ...scoreClaims(labels, audit, pairs, keys),
  };
}
