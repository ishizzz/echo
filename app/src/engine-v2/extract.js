// v2 stage 1: structured statements, with every measured statement kept whole so later stages can
// cite the exact sentence. Reuses the v1 extractor contract (claim.js) unchanged.
import { extractClaims, validateClaim } from '../engine/claim.js';
import { profile, tokens } from '../engine/text.js';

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
function outcomeOf(c) {
  const m = PARTIAL_PASS.exec(c.text);
  if (m && Number(m[1].replace(/,/g, '')) < Number(m[2].replace(/,/g, ''))) return 'fail';
  return c.outcome ?? null;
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
          id: c.id,
          key: issue.key,
          text: c.text,
          outcome: outcomeOf(c),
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
