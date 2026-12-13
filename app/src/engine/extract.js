// Stage 1: turn issues into structured claims, then into the sets the later stages use.
// The extractor is pluggable: any function issue -> Claim[] (see claim.js) can replace the rules.
import { extractClaims, validateClaim } from './claim.js';
import { profile, tokens } from './text.js';

// Matching words and profile for a claim. Derived from the quote; an extractor's `about`
// adds the subject's words and, where given, replaces the metric, statistic and scope.
function matchingOf(c) {
  const fromText = profile(c.text);
  if (!c.about) return { tokens: tokens(c.text), profile: fromText };
  const subjectWords = tokens(c.about.subject);
  const pick = (value, derived) => (value ? [value] : derived);
  return {
    tokens: new Set([...tokens(c.text), ...subjectWords]),
    profile: {
      subject: new Set([...fromText.subject, ...profile(c.about.subject).subject]),
      metrics: pick(c.about.metric !== 'other' && c.about.metric, fromText.metrics),
      stats: pick(c.about.statistic, fromText.stats),
      scopes: pick(c.about.scope, fromText.scopes),
    },
  };
}

export function extract(issues, extractor = extractClaims) {
  const statements = [];
  let invalid = 0;
  for (const issue of issues) {
    for (const claim of extractor(issue)) {
      if (validateClaim(claim, issue).length) invalid += 1;
      else statements.push(claim);
    }
  }

  const byIssue = Map.groupBy(statements, (c) => c.issueKey);
  const assertions = [];
  const evidence = [];
  const targets = [];
  const untested = {};

  for (const issue of issues) {
    const own = byIssue.get(issue.key) ?? [];
    const of = (kind) => own.filter((c) => c.kind === kind);
    const limitations = of('limitation').map((c) => c.text);

    for (const c of of('assertion')) assertions.push({ ...c, key: c.issueKey, ...matchingOf(c) });
    for (const c of of('target')) targets.push(c);

    // Any issue with a measured result is evidence, whatever its summary says.
    const measured = of('measurement');
    if (measured.length) {
      evidence.push({
        key: issue.key,
        refs: measured[0].refs,
        tokens: new Set([...tokens([issue.summary, ...limitations].join(' ')), ...measured.flatMap((c) => [...matchingOf(c).tokens])]),
        measurements: measured.flatMap((c) => c.quantities.map((q) => ({ ...q, sentence: c.text, profile: matchingOf(c).profile }))),
        limitations,
        failures: measured.filter((c) => c.outcome === 'fail').map((c) => c.text),
        recovered: measured.filter((c) => c.outcome === 'recovered').map((c) => c.text),
        passes: measured.filter((c) => c.outcome === 'pass').map((c) => c.text),
        sentences: measured.map((c) => c.text),
      });
    } else if (limitations.length) {
      untested[issue.key] = limitations;
    }
  }

  return { statements, assertions, evidence, targets, untested, invalid };
}
