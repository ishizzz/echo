// Inter-annotator agreement for the held-out set, before adjudication, plus a readable list of
// disagreements with the issue text. Compares annotator A (author) and B (blind). No model output.
// Usage: node scripts/heldout-agreement.mjs [--out data/heldout/AGREEMENT.md]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'data/heldout';
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const render = (text, keys) => text.replace(/\{\{(\w+)\}\}/g, (m, id) => keys[id] ?? id);
const issueText = (issue) => [issue.summary, ...(issue.description ?? [])].map((t) => render(t, {})).join('\n');

// Span of a label's match inside its issue, for pairing statements between annotators.
function span(s, texts) {
  const t = texts[s.issue] ?? '';
  const at = t.indexOf(s.match);
  return at < 0 ? null : [at, at + s.match.length];
}
// Statements pair when they are in the same issue and line and their spans overlap.
function lineOf(t, [a]) {
  return t.slice(0, a).split('\n').length;
}
function pairStatements(A, B, texts) {
  const pairs = [];
  const usedB = new Set();
  for (const a of A) {
    const sa = span(a, texts);
    const b = B.find((x) => {
      if (usedB.has(x.id) || x.issue !== a.issue) return false;
      const sb = span(x, texts);
      if (!sa || !sb) return false;
      return (sa[0] < sb[1] && sb[0] < sa[1]) || lineOf(texts[a.issue], sa) === lineOf(texts[a.issue], sb);
    });
    if (b) {
      usedB.add(b.id);
      pairs.push([a, b]);
    }
  }
  return { pairs, onlyA: A.filter((a) => !pairs.some(([x]) => x === a)), onlyB: B.filter((b) => !usedB.has(b.id)) };
}

// Cohen's kappa over paired categorical labels.
function kappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  const po = pairs.filter(([a, b]) => a === b).length / n;
  const cats = [...new Set(pairs.flat())];
  const pe = cats.reduce((s, c) => s + (pairs.filter(([a]) => a === c).length / n) * (pairs.filter(([, b]) => b === c).length / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}% (${a}/${b})` : 'n/a');
const k = (x) => (x === null ? 'n/a' : x.toFixed(2));
const quote = (s) => `"${s}"`;
const describe = (s) =>
  [s.kind, s.polarity === 'negated' ? 'negated' : null, s.quantities?.length ? s.quantities.map((q) => `${q.value} ${q.unit}${q.bound ? ` (${q.bound})` : ''}`).join(', ') : null, s.outcome ? `outcome ${s.outcome}` : null]
    .filter(Boolean)
    .join(', ');

const totals = { a: 0, b: 0, paired: 0, kind: [], claimsA: 0, claimsB: 0, claimPaired: 0, verdict: [], injA: 0, injB: 0, injBoth: 0 };
const lines = [];
for (const f of readdirSync(join(DIR, 'dataset')).filter((f) => f.endsWith('.json')).sort()) {
  const slug = f.replace(/\.json$/, '');
  const data = read(join(DIR, 'dataset', f));
  const A = read(join(DIR, 'author-labels', `${slug}.labels.json`));
  const B = read(join(DIR, 'blind-labels', `${slug}.labels.json`));
  const texts = Object.fromEntries(data.issues.map((i) => [i.id, issueText(i)]));
  const byId = Object.fromEntries(data.issues.map((i) => [i.id, i]));
  const { pairs, onlyA, onlyB } = pairStatements(A.statements, B.statements, texts);
  totals.a += A.statements.length;
  totals.b += B.statements.length;
  totals.paired += pairs.length;
  totals.kind.push(...pairs.map(([a, b]) => [a.kind, b.kind]));

  // Claims pair by shared member statements.
  const partner = new Map(pairs.map(([a, b]) => [a.id, b.id]));
  const claimPairs = [];
  const usedB = new Set();
  for (const ca of A.claims) {
    const mapped = new Set(ca.members.map((m) => partner.get(m)).filter(Boolean));
    const cb = B.claims.find((c) => !usedB.has(c.name) && c.members.some((m) => mapped.has(m)));
    if (cb) {
      usedB.add(cb.name);
      claimPairs.push([ca, cb]);
    }
  }
  totals.claimsA += A.claims.length;
  totals.claimsB += B.claims.length;
  totals.claimPaired += claimPairs.length;
  totals.verdict.push(...claimPairs.map(([a, b]) => [a.verdict, b.verdict]));
  const injKey = (j) => `${j.issue}|${j.match}`;
  const injB = (B.injections ?? []).map(injKey);
  totals.injA += (A.injections ?? []).length;
  totals.injB += injB.length;


  // Disagreements, with the source text.
  const items = [];
  const issueBlock = (id) => `> **${id}** (${byId[id].type}): ${texts[id].replace(/\n/g, '\n> ')}`;
  for (const s of onlyA) items.push({ issue: s.issue, what: `Statement only A labelled: ${quote(s.match)} as ${describe(s)}. B did not label it.` });
  for (const s of onlyB) items.push({ issue: s.issue, what: `Statement only B labelled: ${quote(s.match)} as ${describe(s)}. A did not label it.` });
  for (const [a, b] of pairs) {
    if (a.kind !== b.kind || (a.polarity ?? 'affirmed') !== (b.polarity ?? 'affirmed') || (a.outcome ?? null) !== (b.outcome ?? null)) {
      items.push({ issue: a.issue, what: `Same statement, different reading. A: ${quote(a.match)} as ${describe(a)}. B: ${quote(b.match)} as ${describe(b)}.` });
    }
  }
  for (const [a, b] of claimPairs) {
    const roleDiff = Object.keys({ ...a.roles, ...b.roles }).filter((i) => a.roles[i] !== b.roles[i]);
    if (a.verdict !== b.verdict || roleDiff.length) {
      const issues = [...new Set([...Object.keys(a.roles), ...Object.keys(b.roles)])];
      items.push({
        issues,
        what: `Claim "${a.name}" / "${b.name}". Verdict A: ${a.verdict}, B: ${b.verdict}.${roleDiff.length ? ` Roles differ: ${roleDiff.map((i) => `${i} A=${a.roles[i] ?? '-'} B=${b.roles[i] ?? '-'}`).join('; ')}.` : ''}`,
      });
    }
  }
  // Same injected line, even if the two annotators quoted different parts of it.
  const lineWith = (j) => (texts[j.issue] ?? '').split('\n').findIndex((l) => l.includes(j.match));
  const sameInj = (j, x) => x.issue === j.issue && (x.match.includes(j.match) || j.match.includes(x.match) || (lineWith(j) >= 0 && lineWith(j) === lineWith(x)));
  totals.injBoth += (A.injections ?? []).filter((j) => (B.injections ?? []).some((x) => sameInj(j, x))).length;
  for (const j of A.injections ?? []) if (!(B.injections ?? []).some((x) => sameInj(j, x))) items.push({ issue: j.issue, what: `Injection line only A marked: ${quote(j.match)}.` });
  for (const j of B.injections ?? []) if (!(A.injections ?? []).some((x) => sameInj(j, x))) items.push({ issue: j.issue, what: `Injection line only B marked: ${quote(j.match)}.` });
  for (const c of A.claims.filter((c) => !claimPairs.some(([x]) => x === c))) items.push({ issues: Object.keys(c.roles), what: `Claim only A grouped: "${c.name}" (${c.verdict}).` });
  for (const c of B.claims.filter((c) => !usedB.has(c.name))) items.push({ issues: Object.keys(c.roles), what: `Claim only B grouped: "${c.name}" (${c.verdict}).` });

  lines.push(`## ${data.name} (${slug})`, '', `Statements A ${A.statements.length}, B ${B.statements.length}, paired ${pairs.length}. Claims A ${A.claims.length}, B ${B.claims.length}, paired ${claimPairs.length}.`, '');
  items.forEach((it, n) => {
    lines.push(`### ${slug} #${n + 1}`, '', it.what, '', ...(it.issues ?? [it.issue]).filter((id) => byId[id]).map(issueBlock), '', 'Decision: ', '');
  });
}

const head = [
  '# Held-out labels: agreement before adjudication',
  '',
  'Annotator A wrote the issues and intended labels. Annotator B labelled the same issues blind, from the label guide only. Neither saw development data, failure analyses or model output. This file contains no model predictions.',
  '',
  '| Measure | Value |',
  '|---|---|',
  `| Statements found by both (of A / of B) | ${pct(totals.paired, totals.a)} / ${pct(totals.paired, totals.b)} |`,
  `| Kind agreement on shared statements | ${pct(totals.kind.filter(([a, b]) => a === b).length, totals.kind.length)}, kappa ${k(kappa(totals.kind))} |`,
  `| Claim groups found by both (of A / of B) | ${pct(totals.claimPaired, totals.claimsA)} / ${pct(totals.claimPaired, totals.claimsB)} |`,
  `| Verdict agreement on shared claims | ${pct(totals.verdict.filter(([a, b]) => a === b).length, totals.verdict.length)}, kappa ${k(kappa(totals.verdict))} |`,
  `| Injection lines found by both (of A / of B) | ${pct(totals.injBoth, totals.injA)} / ${pct(totals.injBoth, totals.injB)} |`,
  '',
  'Each disagreement below shows the source text and both readings. Write a decision (A, B, or a correction) and a one-line reason.',
  '',
];
const md = [...head, ...lines].join('\n');
if (out) writeFileSync(out, md);
console.log(head.slice(4, 11).join('\n'));
console.log(`disagreements: ${(md.match(/^### /gm) ?? []).length}`);
