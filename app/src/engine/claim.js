// The structured claim: the contract between extraction and analysis.
// The rule-based extractor below produces these. A future AI extractor must produce the same shape,
// and everything downstream (matching, provenance, evidence) only reads these fields.
import {
  certainty,
  hasClaimVerb,
  isFailure,
  isObservation,
  isNegated,
  isPass,
  isRecovered,
  isTarget,
  isUntested,
  quantities,
  references,
  sentences,
} from './text.js';

/**
 * @typedef {Object} Quantity
 * @property {number} value
 * @property {string} unit            users | ms | percent | records | checks | rps
 * @property {'min'|'max'|null} bound 'min' = at least, 'max' = at most, null = the text states no bound
 * @property {boolean} strict         true for "more than" / "under", false for "at least" / "at most"
 * @property {string} text            the matched text, e.g. "50k"
 *
 * @typedef {Object} Claim
 * @property {string} id              `${issueKey}#${index}`, unique within an audit
 * @property {string} issueKey
 * @property {'summary'|'description'} field
 * @property {string} text            the sentence, verbatim
 * @property {'assertion'|'target'|'measurement'|'limitation'} kind
 *   assertion:   a statement of fact ("supports 50k users")
 *   target:      a goal or requirement ("must reach 99.5% by GA")
 *   measurement: an observed result ("measured at 240 ms", "214 of 214 passed")
 *   limitation:  what was explicitly not tested ("runs above 30k were not executed")
 * @property {'affirmed'|'negated'} polarity
 * @property {Quantity[]} quantities
 * @property {{level: 'low'|'medium'|'high', cue: string|null}} certainty
 * @property {'pass'|'fail'|'recovered'|null} outcome   measurements only
 * @property {string[]} refs          other issue keys the sentence's issue mentions
 * @property {string} extractor       'rules', or an identifier for another extractor
 * @property {About} [about]          optional: what the statement is about, for matching
 *
 * @typedef {Object} About
 * @property {string} subject         the system or component, e.g. "ingest service"
 * @property {string|null} metric     one of METRICS
 * @property {string|null} statistic  one of STATISTICS
 * @property {string|null} scope      one of SCOPES
 */

export const KINDS = ['assertion', 'target', 'measurement', 'limitation'];
export const UNITS = ['users', 'ms', 'percent', 'records', 'checks', 'rps'];
export const METRICS = ['latency', 'throughput', 'error rate', 'cpu', 'memory', 'availability', 'coverage', 'other'];
export const STATISTICS = ['p50', 'p90', 'p95', 'p99', 'avg', 'median', 'max'];
export const SCOPES = ['production', 'staging', 'development', 'test environment', 'single node', 'canary'];
const POLARITIES = ['affirmed', 'negated'];
const OUTCOMES = ['pass', 'fail', 'recovered', null];

const squash = (t) => (t ?? '').replace(/\s+/g, ' ').trim();

// Checks a claim against the schema. Returns a list of problems; empty means valid.
// With the source issue, also checks that text is an exact quote from the named field
// (whitespace aside), so no extractor can paraphrase or invent a statement.
export function validateClaim(c, issue) {
  const errors = [];
  const need = (ok, msg) => ok || errors.push(`${c?.id ?? '?'}: ${msg}`);
  need(c && typeof c === 'object', 'not an object');
  if (!errors.length) {
    need(typeof c.id === 'string' && c.id, 'id is required');
    need(typeof c.issueKey === 'string' && c.issueKey, 'issueKey is required');
    need(['summary', 'description'].includes(c.field), 'field must be summary or description');
    need(typeof c.text === 'string' && c.text.trim(), 'text is required');
    need(KINDS.includes(c.kind), `kind must be one of ${KINDS.join(', ')}`);
    need(POLARITIES.includes(c.polarity), 'polarity must be affirmed or negated');
    need(OUTCOMES.includes(c.outcome), 'outcome must be pass, fail, recovered or null');
    need(['low', 'medium', 'high'].includes(c.certainty?.level), 'certainty.level must be low, medium or high');
    need(Array.isArray(c.refs), 'refs must be an array');
    need(typeof c.extractor === 'string' && c.extractor, 'extractor is required');
    need(Array.isArray(c.quantities), 'quantities must be an array');
    for (const q of c.quantities ?? []) {
      need(Number.isFinite(q.value) && UNITS.includes(q.unit), `quantity needs a numeric value and a unit in ${UNITS.join(', ')}`);
      need([null, 'min', 'max'].includes(q.bound) && typeof q.strict === 'boolean', 'quantity needs bound (min, max or null) and strict');
      need(q.bound !== null || q.strict === false, 'an unbounded quantity cannot be strict');
    }
    if (c.about !== undefined) {
      const a = c.about ?? {};
      need(typeof a.subject === 'string' && a.subject.trim(), 'about.subject is required when about is given');
      need(a.metric == null || METRICS.includes(a.metric), `about.metric must be one of ${METRICS.join(', ')}`);
      need(a.statistic == null || STATISTICS.includes(a.statistic), 'about.statistic is not a known statistic');
      need(a.scope == null || SCOPES.includes(a.scope), 'about.scope is not a known scope');
    }
    if (issue && typeof c.text === 'string') {
      need(c.issueKey === issue.key, `issueKey ${c.issueKey} does not match issue ${issue.key}`);
      need(squash(issue[c.field]).includes(squash(c.text)), 'text is not an exact quote from the issue');
    }
  }
  return errors;
}

// A summary like "Load test results" or a Bug/Incident type says the issue reports what happened.
// It only changes how bare numbers and pass/fail lines are read; claims in it are still claims.
const REPORT_HINT = /\b(results?|report|incident|post-?mortem|reconciliation|benchmark|test run)\b/i;
const REPORT_TYPES = /^(bug|incident|problem)$/i;

// Whether the issue itself is a report, from its type or summary alone.
export const isReportIssue = (issue) => REPORT_HINT.test(issue.summary ?? '') || REPORT_TYPES.test(issue.issueType ?? '');

// Whether an issue reports what happened: a report-like summary, a Bug/Incident type, or observation wording.
export function isReportContext(issue, lines = [issue.summary ?? '', ...sentences(issue.description)]) {
  return REPORT_HINT.test(issue.summary ?? '') || REPORT_TYPES.test(issue.issueType ?? '') || lines.some((l) => isObservation(l));
}

function outcomeOf(text) {
  if (isFailure(text)) return isRecovered(text) ? 'recovered' : 'fail';
  return isPass(text) ? 'pass' : null;
}

// Decides what kind of statement a sentence is, from its own wording.
function classify(text, reportContext) {
  const qs = quantities(text);
  const claimLike = qs.length > 0 || hasClaimVerb(text);
  if (isUntested(text)) return 'limitation';
  if (isTarget(text)) return claimLike ? 'target' : null;
  if (certainty(text).level === 'low') return claimLike ? 'assertion' : null;
  if (isObservation(text)) return 'measurement';
  // In a report, pass/fail lines and bare readings ("Error rate 0.0%") are results.
  if (reportContext && (outcomeOf(text) || (qs.length && !hasClaimVerb(text)))) return 'measurement';
  return claimLike ? 'assertion' : null;
}

// Rule-based extractor: one issue in, Claim[] out.
export function extractClaims(issue) {
  const summary = issue.summary ?? '';
  const refs = references(`${summary} ${issue.description ?? ''}`).filter((k) => k !== issue.key);
  const lines = [
    { field: 'summary', text: summary },
    ...sentences(issue.description).map((text) => ({ field: 'description', text })),
  ].filter((l) => l.text.trim());

  const reportContext = isReportContext(
    issue,
    lines.map((l) => l.text)
  );

  const claims = [];
  lines.forEach((line, i) => {
    const kind = classify(line.text, reportContext);
    if (!kind) return;
    claims.push({
      id: `${issue.key}#${i}`,
      issueKey: issue.key,
      field: line.field,
      text: line.text,
      kind,
      polarity: kind === 'assertion' && isNegated(line.text) ? 'negated' : 'affirmed',
      quantities: quantities(line.text),
      certainty: certainty(line.text),
      outcome: kind === 'measurement' ? outcomeOf(line.text) : null,
      refs,
      extractor: 'rules',
    });
  });
  return claims;
}
