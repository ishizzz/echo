// v2 stage 1: structured statements, with every measured statement kept whole so later stages can
// cite the exact sentence. Reuses the v1 extractor contract (claim.js) unchanged.
import { extractClaims, validateClaim } from '../engine/claim.js';
import { isFailure, isPass, profile, quantities, tokens } from '../engine/text.js';
import { attribute } from './attribution.js';

// Words that describe a method, not a restatement: a real test result usually names how it was obtained.
const METHOD = /\b(measured|benchmark|load test|soak|suite|runs?|p\d\d|observed|checks|median|average|mean|dashboard|tested|test run)\b/i;

// Matching words and profile, as in v1: the extractor's `about` adds subject words and fixes metric, statistic, scope.
export function matchingOf(c) {
  const fromText = profile(c.text);
  if (!c.about) return { tokens: tokens(c.text), profile: fromText };
  const pick = (value, derived) => (value ? [value] : derived);
  return {
    tokens: new Set([...tokens(c.text), ...tokens(c.about.subject)]),
    profile: {
      subject: new Set([...fromText.subject, ...profile(c.about.subject).subject]),
      metrics: pick(c.about.metric !== 'other' && c.about.metric, fromText.metrics),
      stats: pick(c.about.statistic, fromText.stats),
      scopes: pick(c.about.scope, fromText.scopes),
    },
  };
}

// A "measurement" that cites another issue and only repeats that issue's claimed number, with no method,
// is a restatement ("cold start verified at 1,800 ms (see TM-3)"), not a test result.
function restatements(statements) {
  const claimed = (key) => statements.filter((c) => c.issueKey === key && c.kind === 'assertion').flatMap((c) => c.quantities);
  return statements.map((c) => {
    if (c.kind !== 'measurement' || !c.quantities.length || !(c.refs ?? []).length || METHOD.test(c.text)) return c;
    const cited = c.refs.flatMap(claimed);
    const repeats = c.quantities.every((q) => cited.some((x) => x.unit === q.unit && x.value === q.value));
    return repeats ? { ...c, kind: 'assertion', outcome: null, restated: true } : c;
  });
}

// "0 of 12 checks passed" is not a pass, whatever the extractor said: fewer than all passing is a failure.
const PARTIAL_PASS = /\b(\d[\d,]*)\s+(?:of|\/)\s+(\d[\d,]*)\b[^.;]*?\bpass(?:ed|es)?\b/i;
// A failure word that names a metric ("error rate 0.1%", "failure rate", "packet loss of 0.2%") reports a
// measurement. On its own it says nothing about whether the test passed.
const METRIC_NAME = /\b(?:error|failure|fail|timeout|retry|drop|loss)\s+(?:rates?|ratios?|percentages?|counts?|budgets?)\b|\b(?:packet|data|frame)\s+loss\b/gi;
// An explicitly breached acceptance limit is a failure, even in a run reported as passed.
const LIMIT = String.raw`(?:threshold|limit|budget|maximum|max|slo|sla|acceptance criteri(?:a|on))`;
// Up to n characters within one clause: numbers like 1,000 or 1.5 do not end it, ", " and "; " do.
const WITHIN = (n) => String.raw`(?:(?![.;,]\s)[^\n]){0,${n}}?`;
const BREACH = new RegExp(
  [
    String.raw`\b(?:exceed(?:ed|s|ing)?|breach(?:ed|es|ing)?|violat(?:ed|es|ing)|missed|did not meet|not met|outside)\b${WITHIN(40)}\b${LIMIT}\b`,
    String.raw`\b(?:above|over)\s+(?:the\s+)?(?:[\d.,]+\s*(?:%|ms|s)?\s+)?(?:[a-z-]+\s+)?${LIMIT}\b`,
    String.raw`\b${LIMIT}\b${WITHIN(30)}\b(?:exceeded|breached|violated|missed|not met)\b`,
  ].join('|'),
  'i'
);
// "did not exceed the threshold", "never went over the limit": a limit that held is not a breach.
const NO_BREACH = /\b(?:not|never|without|no)\s+(?:\w+\s+)?(?:exceed|breach|violat|miss|go(?:ne)?\s+(?:above|over)|went\s+(?:above|over))/i;
// Clauses of one sentence, so a breach is tied to the measurement it is about.
const CLAUSE = /[,;]\s|\b(?:but|while|whereas|although)\b/i;

// The outcome of a measured statement, and which units a failure is about (null: the run as a whole).
// Only failures are scoped: "throughput 6,000 rps, error rate 2.4% above the 1% threshold" fails on the
// error rate, not on the throughput measured in the same sentence.
function outcomeOf(c) {
  const m = PARTIAL_PASS.exec(c.text);
  if (m && Number(m[1].replace(/,/g, '')) < Number(m[2].replace(/,/g, ''))) return { outcome: 'fail', failOn: null };
  const breached = c.text.split(CLAUSE).filter((part) => part && BREACH.test(part) && !NO_BREACH.test(part));
  if (breached.length) {
    const units = [...new Set(breached.flatMap((part) => quantities(part).map((q) => q.unit)))];
    const general = c.text.replace(METRIC_NAME, ' ').replace(BREACH, ' ');
    return { outcome: 'fail', failOn: units.length && !isFailure(general) ? units : null };
  }
  // The rule extractor reads any failure word as a failed test. A metric name alone is not one.
  if (c.extractor === 'rules' && c.outcome === 'fail') {
    const rest = c.text.replace(METRIC_NAME, ' ');
    if (!isFailure(rest)) return { outcome: isPass(rest) ? 'pass' : null, failOn: null };
  }
  return { outcome: c.outcome ?? null, failOn: null };
}

export function extract(issues, extractor = extractClaims) {
  const raw = [];
  let invalid = 0;
  for (const issue of issues) {
    for (const claim of extractor(issue)) {
      if (validateClaim(claim, issue).length) invalid += 1;
      else raw.push(claim);
    }
  }
  const statements = restatements(raw);

  const byIssue = Map.groupBy(statements, (c) => c.issueKey);
  const assertions = [];
  const evidence = [];
  const targets = [];
  const untested = {};

  for (const issue of issues) {
    const own = byIssue.get(issue.key) ?? [];
    const of = (kind) => own.filter((c) => c.kind === kind);
    const limitations = of('limitation').map((c) => ({ text: c.text, ...matchingOf(c), quantities: c.quantities }));

    for (const c of of('assertion')) assertions.push({ ...c, key: c.issueKey, ...matchingOf(c) });
    for (const c of of('target')) targets.push(c);

    const measured = of('measurement');
    if (measured.length) {
      evidence.push({
        key: issue.key,
        refs: [...new Set(measured.flatMap((c) => c.refs ?? []))],
        tokens: new Set([...tokens(issue.summary), ...measured.flatMap((c) => [...matchingOf(c).tokens])]),
        limitations,
        statements: measured.map((c) => ({
          attribution: attribute(c.text, matchingOf(c).profile.subject, issue, measured.map((m) => m.text)),
          id: c.id,
          key: issue.key,
          text: c.text,
          ...outcomeOf(c),
          polarity: c.polarity ?? 'affirmed',
          refs: c.refs ?? [],
          quantities: c.quantities,
          ...matchingOf(c),
        })),
      });
    } else if (limitations.length) {
      untested[issue.key] = limitations.map((l) => l.text);
    }
  }

  return { statements, assertions, evidence, targets, untested, invalid };
}
