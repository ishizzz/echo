// v2 stage 3: evidence qualification. A candidate counts as evidence only if it is about the same thing.
// Explicit incompatibilities (subject, metric, statistic, scope, polarity, denominator) always win over
// citations and similarity, which are only how the candidate was found.
import { profile, tokens } from '../engine/text.js';
import { MEASURE_WORDS } from './attribution.js';

// Which metric words can describe a number in each unit (as in v1).
const METRIC_UNITS = {
  latency: ['ms'],
  throughput: ['rps', 'records'],
  'error rate': ['percent'],
  cpu: ['percent'],
  memory: ['percent'],
  availability: ['percent'],
  coverage: ['percent'],
};
// What a rate or count is "per": crash-free users and crash-free sessions are different metrics.
const DENOMS = ['session', 'user', 'device', 'request', 'account', 'record', 'query', 'job', 'order', 'invoice', 'tenant', 'transaction'];
export const denoms = (text) => DENOMS.filter((d) => new RegExp(`\\b${d}s?\\b`, 'i').test(text ?? ''));
const NEGATION = /\b(?:not|never|cannot|can't|doesn'?t|don'?t|isn'?t|aren'?t|won'?t|no longer|without)\b(.*)$/i;
// The words a negative claim is about: "doesn't store TOTP secrets in plaintext" -> store, totp, secret, plaintext.
export const negatedTerms = (text) => [...tokens(NEGATION.exec(text ?? '')?.[1] ?? '')];

// Where the number came from is not where the claim applies. "Estimate from single-node benchmarks: the cluster
// handles 50k users" claims nothing about a single node; "handles 5,000 users in production" claims production.
// Source and method phrases are removed before reading the claim's own scope.
const SOURCE_PHRASE = /\b(?:from|based on|per|according to|using|derived from|extrapolated from|measured on|benchmarked on)\b[^,.;:]*/gi;
const METHOD_PHRASE = /\b[\w-]+(?:\s+[\w-]+)?\s+(?:benchmarks?|tests?|test runs?|load tests?|measurements?|numbers|figures|data|runs?)\b/gi;
export function claimScopes(a) {
  const own = profile(a.text.replace(SOURCE_PHRASE, ' ').replace(METHOD_PHRASE, ' ')).scopes;
  const mentioned = profile(a.text).scopes;
  // A scope from the extractor's structured fields counts unless the text only mentions it as source or method.
  return [...new Set(a.profile.scopes.filter((s) => own.includes(s) || !mentioned.includes(s)))];
}

const clash = (a, b) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));
const metricsFor = (unit, metrics) => metrics.filter((m) => METRIC_UNITS[m]?.includes(unit));

export function claimProfile(assertions) {
  return {
    keys: new Set(assertions.map((a) => a.key)),
    subject: new Set(assertions.flatMap((a) => [...a.profile.subject])),
    heads: [...new Set(assertions.map((a) => [...a.profile.subject][0]).filter(Boolean))],
    metrics: [...new Set(assertions.flatMap((a) => a.profile.metrics))],
    stats: [...new Set(assertions.flatMap((a) => a.profile.stats))],
    scopes: [...new Set(assertions.flatMap(claimScopes))],
    denoms: [...new Set(assertions.flatMap((a) => denoms(a.text)))],
    units: [...new Set(assertions.flatMap((a) => a.quantities.map((q) => q.unit)))],
    negative: assertions.every((a) => a.polarity === 'negated'),
    negatedTerms: [...new Set(assertions.flatMap((a) => negatedTerms(a.text)))],
  };
}

// Returns { ok: true, use, reason } or { ok: false, reason }. use: 'measurement' (a number to compare),
// 'outcome' (a pass, fail or retried result about the claim) or 'negative-test'.
export function qualify(claim, candidate) {
  const s = candidate.statement;
  const p = s.profile;
  const cites = s.refs.some((r) => claim.keys.has(r));
  // What the statement is about (attribution.js): its own subject, else its test's, else its issue's.
  // A unit or measure word ("concurrent users") is never enough to tie two statements together.
  const a = s.attribution ?? { subject: p.subject, source: 'statement', ambiguous: false, excluded: new Set() };
  const subject = a.subject;
  const claimSubject = [...claim.subject].filter((t) => !MEASURE_WORDS.has(t));
  const shared = claimSubject.filter((t) => subject.has(t));
  const from = a.source === 'statement' ? '' : ` (from the ${a.source})`;

  // Explicit incompatibilities first. Citations and similarity cannot override these.
  if (s.polarity === 'negated' && !claim.negative) return { ok: false, reason: 'states the opposite (polarity)' };
  // An explicit exclusion overrides any inferred match: "the application platform was not part of this test".
  const excluded = claimSubject.filter((t) => a.excluded?.has(t));
  if (excluded.length) return { ok: false, reason: `its test report says ${excluded.join(', ')} was not part of the test: "${a.exclusion}"` };
  if (subject.size && claimSubject.length && !shared.length) {
    return { ok: false, reason: a.source === 'statement' ? 'about a different subject' : `measured in a test of something else${from}: "${a.text}"` };
  }
  // The thing each sentence leads with must match: "Search API latency" is not about "Checkout API latency",
  // even though both mention the API.
  const head = [...subject][0];
  if (head && claimSubject.length && !claim.subject.has(head) && !claim.heads.some((h) => subject.has(h))) {
    return { ok: false, reason: `about ${head}, not ${claim.heads.join(' or ')}${from}` };
  }
  if (clash(claim.stats, p.stats)) return { ok: false, reason: `different statistic (${p.stats.join(', ')} vs ${claim.stats.join(', ')})` };
  // A different scope is related evidence that cannot verify the claim: kept, so the claim reads unverified.
  if (clash(claim.scopes, p.scopes)) {
    const tied = shared.length || (subject.size === 0 && !a.ambiguous && candidate.linked);
    return { ok: false, outOfScope: Boolean(tied), reason: `measured in ${p.scopes.join(', ')}, but the claim is about ${claim.scopes.join(', ')}` };
  }
  if (clash(claim.denoms, denoms(s.text))) return { ok: false, reason: `different denominator (${denoms(s.text).join(', ')} vs ${claim.denoms.join(', ')})` };

  // Negative claims need a test of the negative proposition itself, not a generic pass.
  if (claim.negative) {
    const hits = claim.negatedTerms.filter((t) => s.tokens.has(t));
    if ((s.outcome === 'pass' || s.outcome === 'fail') && hits.length >= 2) {
      return { ok: true, use: 'negative-test', reason: `tests the negative claim directly (${hits.join(', ')})` };
    }
    return { ok: false, reason: 'does not test the negative claim specifically' };
  }

  const subjectReason = shared.length ? `subject: ${shared.join(', ')}${from}` : 'no subject of its own, but cites or links the claim';
  // A number in a unit the claim uses, with no metric clash for that unit.
  const sameUnit = s.quantities.filter((q) => claim.units.includes(q.unit));
  if (sameUnit.length) {
    const metricClash = sameUnit.every((q) => clash(metricsFor(q.unit, claim.metrics), metricsFor(q.unit, p.metrics)));
    if (metricClash) return { ok: false, reason: `different metric (${p.metrics.join(', ')} vs ${claim.metrics.join(', ')})` };
    if (!shared.length && a.ambiguous) return { ok: false, reason: `it is unclear which system was measured: "${a.text}"` };
    if (!shared.length && !(subject.size === 0 && candidate.linked)) return { ok: false, reason: 'same unit, but nothing ties it to the claim' };
    const detail = [`same unit (${sameUnit.map((q) => q.unit).join(', ')})`, subjectReason];
    if (p.stats.length) detail.push(`statistic: ${p.stats.join(', ')}`);
    if (p.scopes.length) detail.push(`scope: ${p.scopes.join(', ')}`);
    return { ok: true, use: 'measurement', reason: detail.join('; ') };
  }

  // A claim without numbers that names its evidence issue ("Load testing: done, see EVAL-5") is about that report.
  if (!claim.units.length && candidate.claimCites && (s.quantities.length || s.outcome)) {
    return { ok: true, use: s.outcome ? 'outcome' : 'cited-result', reason: `the claim cites ${s.key}, which reports this result` };
  }
  // A pass, fail or retried result without a comparable number: it must be about this claim specifically,
  // in its own words. Attribution from the surrounding test is used only to compare numbers.
  if (s.outcome && s.outcome !== 'null') {
    const own = candidate.shared;
    const ownReason = `subject: ${own.join(', ')}`;
    if (cites && own.length) return { ok: true, use: 'outcome', reason: `cites the claim; ${ownReason}` };
    if (own.length >= 2) return { ok: true, use: 'outcome', reason: ownReason };
    return { ok: false, reason: 'a result about something only loosely related' };
  }
  return { ok: false, reason: 'no comparable number or result' };
}
