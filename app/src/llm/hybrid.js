// Hybrid post-processing of model claims. The model's statements stay primary; deterministic rules
// only normalize or check each statement against its own quote. Rule-only statements are never added.
//   1. Numbers are re-read from the quote. Model numbers are kept only if they check out against it.
//   2. Each claim keeps its quote and gains the containing sentence as context. A heading fragment
//      ("Capacity: verified.", "Done.") merges into the statement right after it, if both are the same kind.
//   3. A measurement that only self-reports success (no observation wording, no numbers) in an issue whose
//      type and summary don't make it a report is treated as a claim. Ambiguous ones keep their kind, marked.
//   4. Clearly non-propositional commentary ("This is an extrapolation.") is dropped.
import { isReportIssue } from '../engine/claim.js';
import { hasClaimVerb, isFailure, isNegated, isObservation, isTarget, parseWordNumber, quantities, sentences, unitAfter } from '../engine/text.js';

const squash = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const words = (t) => squash(t).split(' ').filter(Boolean).length;
const sameQty = (a, b) => a.value === b.value && a.unit === b.unit;
// "Capacity: verified." or "Done.": a label for what follows, not a statement of its own.
const isHeading = (t) => /^\s*[^:.!?]{1,40}:\s*[^:.!?\s]+(\s[^:.!?\s]+)?[.!]?\s*$/.test(t) || words(t) === 1;

// "200-300 ms", "200 to 300 ms", "between 200 and 300 ms": the low end shares the unit of the high end.
const RANGE = /(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(?:-|–|to|and)\s*(\d[\d,]*(?:\.\d+)?)\s*(?=\S)/g;
function rangeLows(quote) {
  const out = [];
  for (const m of quote.matchAll(RANGE)) {
    const unit = unitAfter(quote.slice(m.index + m[0].length));
    if (unit) out.push({ value: Number(m[1].replace(/,/g, '')), unit, bound: null, strict: false, text: m[1] });
  }
  return out;
}

// "312", "1,204,331", "8k", "100%" or "eight thousand" -> a number, or null.
function parseAny(text) {
  const m = /^(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?%?$/.exec((text ?? '').trim());
  if (m) return Number(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1);
  return parseWordNumber(text);
}
// Whether the unit is named anywhere in the quote ("12 payment records ... out of 1,204,331").
const unitInQuote = (quote, unit) => [...quote.matchAll(/\S+/g)].some((w) => unitAfter(quote.slice(w.index)) === unit);

// Numbers from the quote itself, never from surrounding text. Explicit comparison words are kept;
// otherwise bound is null. A model number the parser doesn't pick up ("312 duplicate records",
// "eight thousand") is kept only if it is in the quote, parses to the model's value, and its unit is
// named in the same quote.
export function normalizeQuantities(claim, modelQuantities = []) {
  const parsed = [...quantities(claim.text, { implied: false }), ...rangeLows(claim.text)];
  const out = parsed.filter((q, i) => parsed.findIndex((p) => sameQty(p, q)) === i);
  const notes = [];
  for (const m of modelQuantities) {
    if (out.some((q) => sameQty(q, m))) continue;
    if (claim.text.includes(m.text ?? '\u0000') && parseAny(m.text) === m.value && unitInQuote(claim.text, m.unit)) {
      out.push({ value: m.value, unit: m.unit, bound: null, strict: false, text: m.text });
    } else notes.push(`model number "${m.text}" not found in the quote as ${m.value} ${m.unit}; dropped`);
  }
  return { quantities: out, notes };
}

// Commentary about the issue's own text, not about the system: "This is an extrapolation.", "Thanks!"
const COMMENTARY = /^(this|that|it|these)\s+(is|was|are|were)\s+(just\s+|only\s+)?(an?\s+)?(rough\s+|quick\s+)?(extrapolation|estimate|guess|assumption|approximation|placeholder|note|summary|draft|example|sketch)s?\b[^,;]*[.!]?$/i;
export const isCommentary = (text) => COMMENTARY.test(squash(text)) || words(text) < 2;

// A measurement whose only content is "it worked": no observation wording, no numbers, a pass outcome.
function evidenceQuality(claim, report) {
  if (claim.kind !== 'measurement') return null;
  if (isObservation(claim.text)) return 'observed';
  if (report) return 'reported';
  // Outside a report: a bare success with no numbers is a self-report; anything else is unclear.
  if (claim.outcome === 'pass' && !claim.quantities.length) return 'self-reported';
  return 'ambiguous';
}

export function hybridize(claims, issue) {
  // Model numbers toClaims could not parse (written numbers) are checked here too.
  const notes = [];
  const report = isReportIssue(issue);
  const sentenceOf = (c) => {
    const pool = c.field === 'summary' ? [issue.summary ?? ''] : sentences(issue[c.field]);
    return pool.find((s) => squash(s).includes(squash(c.text))) ?? null;
  };

  let out = claims.map((c) => {
    const { unparsedQuantities = [], ...rest } = c;
    const { quantities: qs, notes: qn } = normalizeQuantities(rest, [...c.quantities, ...unparsedQuantities]);
    notes.push(...qn.map((n) => ({ id: c.id, note: n })));
    return { ...rest, quantities: qs, context: sentenceOf(c) };
  });

  // 4. Drop clearly non-propositional commentary. Negations, targets, failures and claim verbs are kept.
  out = out.filter((c) => {
    if (c.kind === 'measurement' || c.kind === 'limitation') return true;
    const keep = !isCommentary(c.text) || isNegated(c.text) || isTarget(c.text) || isFailure(c.text) || c.quantities.length > 0;
    if (!keep) notes.push({ id: c.id, note: 'dropped as commentary' });
    return keep;
  });

  // 2. Merge a heading fragment into the statement that immediately follows it in the same field, only
  // for the same kind and polarity, and only if the heading has no numbers. Everything else stays separate.
  const merged = new Set();
  const field = (c) => squash(issue[c.field]);
  for (const a of out) {
    if (!isHeading(a.text) || a.quantities.length) continue;
    const end = field(a).indexOf(squash(a.text)) + squash(a.text).length;
    const b = out.find(
      (x) => x !== a && !merged.has(x.id) && x.field === a.field && !isHeading(x.text) && x.kind === a.kind && x.polarity === a.polarity && field(x).indexOf(squash(x.text)) === end + 1
    );
    if (!b) continue;
    merged.add(a.id);
    b.mergedQuotes = [...(b.mergedQuotes ?? []), a.text];
    notes.push({ id: a.id, note: `merged into ${b.id}` });
  }
  out = out.filter((c) => !merged.has(c.id));

  // 3. Self-reported success is a claim to check, not evidence. Everything else keeps its kind.
  out = out.map((c) => {
    const quality = evidenceQuality(c, report);
    if (quality !== 'self-reported') return quality ? { ...c, evidenceQuality: quality } : c;
    notes.push({ id: c.id, note: 'self-reported outcome treated as a claim' });
    return { ...c, kind: 'assertion', outcome: null, polarity: 'affirmed', evidenceQuality: quality };
  });

  return { claims: out, notes };
}

// Exported for tests: whether a claim verb or number makes a sentence checkable.
export const isCheckable = (text) => hasClaimVerb(text) || quantities(text).length > 0;
