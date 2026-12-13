// Stage 1: pull assertions and evidence out of normalized Jira issues.
import {
  certainty,
  hasClaimVerb,
  isFailure,
  isMeasurement,
  isNegated,
  isPass,
  isRecovered,
  isUntested,
  quantities,
  references,
  sentences,
  tokens,
} from './text.js';

// Issues whose summary reads like a report are treated as evidence, not assertions.
const REPORT = /\b(results?|report|incident|post-?mortem|reconciliation|benchmark|test run|sign-?off)\b/i;

export const isReport = (issue) => REPORT.test(issue.summary ?? '');

export function extract(issues) {
  const assertions = [];
  const evidence = [];
  const untested = {};
  let negated = 0;

  for (const issue of issues) {
    const summary = issue.summary ?? '';
    const refs = references(`${summary} ${issue.description ?? ''}`).filter((k) => k !== issue.key);
    const lines = sentences(issue.description);

    if (isReport(issue)) {
      const measured = lines.filter((s) => isMeasurement(s) && !isUntested(s));
      const failing = [summary, ...lines].filter(isFailure);
      evidence.push({
        key: issue.key,
        refs,
        tokens: tokens([summary, ...lines].join(' ')),
        measurements: measured.flatMap((s) => quantities(s).map((q) => ({ ...q, sentence: s }))),
        limitations: lines.filter(isUntested),
        failures: failing.filter((s) => !isRecovered(s)),
        recovered: failing.filter(isRecovered),
        passes: lines.filter(isPass),
        sentences: lines,
      });
      continue;
    }

    [summary, ...lines].forEach((text, i) => {
      if (isUntested(text)) {
        (untested[issue.key] ??= []).push(text);
        return;
      }
      const qs = quantities(text);
      const toks = tokens(text);
      if (!(qs.length || hasClaimVerb(text)) || toks.size === 0) return;
      // "does not support 10k rps" is not a claim that it does. Skipped, but counted.
      if (isNegated(text)) {
        negated += 1;
        return;
      }
      assertions.push({ id: `${issue.key}#${i}`, key: issue.key, text, tokens: toks, quantities: qs, certainty: certainty(text), refs });
    });
  }

  return { assertions, evidence, untested, negated };
}
