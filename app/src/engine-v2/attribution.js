// Which system a measured statement is about. "Peak load: 80,000 concurrent users." names no system: the
// unit phrase is not a subject. The subject is taken, in order, from:
//   1. the measured statement itself,
//   2. the issue's description of the test ("Marketing site load test on the CDN ..."),
//   3. the issue summary,
// and left unresolved (ambiguous) when none of these names exactly one test subject. Sentences such as
// "The application platform was not part of this test." record what the test explicitly did not cover.
import { profile, sentences, tokens } from '../engine/text.js';

// Words that come from units and measures, not from the system measured ("concurrent users" -> concurrency).
// Built with the same tokenizer as subjects, which stems words.
const stems = (words) => new Set([...words.split(' '), ...tokens(words)]);
export const MEASURE_WORDS = stems('concurrency concurrent throughput qps tps');
// Words in summaries and test descriptions that name no system: environments are scope, not subject.
const FILLER = stems('pre release result results run runs test tests report validation launch day part scope only env environment staging prod production perf');
const TEST_NOUN = /\b(?:load|stress|soak|perf(?:ormance)?|capacity|integration|regression|smoke)\s+tests?\b|\btest\s+runs?\b|\bbenchmarks?\b|\blighthouse\b|\bk6\b|\bjmeter\b|\bgatling\b/i;
// One test description covering several systems: "Search and checkout load tests", "load tests for search and checkout".
const SEVERAL = /\b\w+\s+(?:and|&)\s+\w+(?:\s+\w+)?\s+(?:load|stress|soak|perf(?:ormance)?|capacity)?\s*tests\b|\btests?\s+(?:for|of|on)\s+[^.;]*\b(?:and|&)\b/i;
const EXCLUSION = /\b(?:was|were|is|are)\s+not\s+(?:part\s+of|included\s+in|covered\s+by|in\s+scope\s+(?:of|for)|tested\s+in)\b|\bout\s+of\s+scope\b|\bexcluded\s+from\b/i;

const subjectOf = (text) => new Set([...profile(text).subject].filter((t) => !MEASURE_WORDS.has(t) && !FILLER.has(t)));

// For each measured statement of an issue: { subject, source, text, ambiguous, excluded }.
// ownSubject is the statement's subject as extracted, including words the AI extractor adds.
export function attribute(statementText, ownSubject, issue, measuredTexts) {
  const own = new Set([...ownSubject].filter((t) => !MEASURE_WORDS.has(t) && !FILLER.has(t)));
  const others = sentences(issue.description ?? '').filter((t) => !measuredTexts.some((m) => m.includes(t) || t.includes(m)));
  const excludedSentences = others.filter((t) => EXCLUSION.test(t));
  const excluded = new Set(excludedSentences.flatMap((t) => [...subjectOf(t.split(EXCLUSION)[0])]));
  const exclusion = excludedSentences[0] ?? null;
  if (own.size) return { subject: own, source: 'statement', text: statementText, ambiguous: false, excluded, exclusion };

  const described = others.filter((t) => TEST_NOUN.test(t) && !EXCLUSION.test(t));
  const named = described.filter((t) => subjectOf(t).size);
  if (named.length === 1 && !SEVERAL.test(named[0])) {
    return { subject: subjectOf(named[0]), source: 'test description', text: named[0], ambiguous: false, excluded, exclusion };
  }
  if (named.length > 1 || named.some((t) => SEVERAL.test(t))) {
    return { subject: new Set(), source: null, text: named.join(' '), ambiguous: true, excluded, exclusion };
  }
  const summary = issue.summary ?? '';
  const fromSummary = subjectOf(summary);
  if (fromSummary.size && !SEVERAL.test(summary)) return { subject: fromSummary, source: 'issue summary', text: summary, ambiguous: false, excluded, exclusion };
  // A summary naming several systems is ambiguous. Nothing naming any system leaves it unattributed: only an
  // explicit citation or Jira link from the claim can tie it to the claim (see qualify.js).
  return { subject: new Set(), source: null, text: fromSummary.size ? summary : null, ambiguous: fromSummary.size > 0, excluded, exclusion };
}
