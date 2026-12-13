// Text primitives for the rule-based engine: sentences, tokens, quantities, references, markers.

const STOPWORDS = new Set(
  (
    'a an the and or but of to in on at for from by with as is are was were be been being it its this that these ' +
    'those our we you they he she i not no all every each any some per via into over under than then so such ' +
    'has have had do does did will would can could should may might must also just only very more most less ' +
    'see add update use make set get new done complete completed completes ticket issue team release source ' +
    'test tests tested testing result results ran run runs support supports supported work works worked ' +
    'handle handles handled verified verify confirmed above below after before because due across against ' +
    'one two three about around roughly approximately out zero'
  ).split(' ')
);

// Words that mean the same thing for matching purposes.
const CONCEPTS = {
  user: 'users',
  users: 'users',
  concurrent: 'concurrency',
  concurrency: 'concurrency',
  scale: 'capacity',
  scales: 'capacity',
  scaling: 'capacity',
  capacity: 'capacity',
  throughput: 'capacity',
  loss: 'integrity',
  lost: 'integrity',
  mismatch: 'integrity',
  mismatches: 'integrity',
  missing: 'integrity',
  discrepancy: 'integrity',
  discrepancies: 'integrity',
  corruption: 'integrity',
  corrupted: 'integrity',
  migrate: 'migration',
  migrated: 'migration',
  migrating: 'migration',
  migration: 'migration',
  sso: 'auth',
  login: 'auth',
  logins: 'auth',
  authentication: 'auth',
  auth: 'auth',
  identity: 'auth',
  provider: 'provider',
  providers: 'provider',
  idp: 'provider',
  latency: 'latency',
  response: 'latency',
};

const UNITS = [
  [/^(concurrent\s+)?users?\b/, 'users'],
  [/^(ms|milliseconds?)\b/, 'ms'],
  [/^(%|percent)/, 'percent'],
  [/^records?\b/, 'records'],
  [/^(checks?|test cases?)\b/, 'checks'],
  [/^(rps|requests per second|req\/s)\b/, 'rps'],
];

export const KEY_PATTERN = /\b[A-Z][A-Z0-9_]+-\d+\b/g;

const HEDGE = /\b(roughly|approximately|approx|about|around|should|could|might|may|expected|expect|likely|probably|assum\w*|believe|extrapolat\w*|back-of-envelope|guess\w*|estimated)\b|~/i;
const ABSOLUTE = /\b(verified|confirmed|guaranteed|proven|definitely|zero|all|every|fully|always|never)\b/i;
const UNTESTED = /\b(not|never)\s+(been\s+)?(executed|tested|run|measured|verified|load tested)\b|\bno\s+(load\s+)?tests?\s+(has|have)\s+been\b|\bwere not executed\b/i;
const MEASUREMENT = /\b(peak|measured|observed|recorded|p\d{2}|latency|error rate|passed|failed|found|reconciliation|benchmark(ed)?|sign-off)\b/i;
const PASS = /\b(passed|succeeded|successful|verified for|no errors|0 errors|all checks)\b/i;
const FAILURE = /\b(fail(ed|ure|ures)?|errors?|mismatch(es)?|missing|lost|incident|defects?|regressions?|outage|discrepanc(y|ies))\b/i;
const CLAIM_VERB = /\b(supports?|handles?|scales?|works?|complete[ds]?|done|verified|tested|passed|guarantee[ds]?|zero|ready|compatible|secure[ds]?)\b/i;
// Only an explicit marker at the start of a line, so "Synthetic monitoring shows..." is kept.
const DISCLAIMER = /^\s*synthetic sample\b/i;
// "never" is left out on purpose: "never drops messages" is a claim, not a negation.
const NEGATION = /\b(not|cannot|can't|doesn't|don't|isn't|aren't|won't|no longer|unable to|fails? to)\b/i;
// Failures that were retried or fixed are noted, but don't contradict a claim.
const RECOVERED = /\b(flaky|flakiness|intermittent|transient|retried|on retry|(passed|succeeded) on (re-?run|retry)|since (fixed|resolved)|was (fixed|resolved))\b/i;

// Comparison words just before a number: "under 200 ms" is an upper bound, "at least 5k" a lower bound.
const MAX_BOUND = /(under|below|less than|at most|up to|no more than|not exceeding|within|<=?|≤)\s*$/;
const MIN_BOUND = /(at least|over|more than|exceeds?|exceeding|minimum of|>=?|≥)\s*$/;
// Percentages of bad things are lower-is-better; other percentages (uptime, coverage) higher-is-better.
const BAD_PERCENT = /\b(error|failure|loss|drop|churn|bounce|cpu|memory|timeout)s?\b/i;

// Splits a description into sentences. Fragments under 4 words join the next sentence,
// so "Capacity: verified. Platform scales to 50k." stays one claim.
// Lines starting "Synthetic sample" are disclaimers and are skipped. Fragments never join across lines.
export function sentences(text) {
  const out = [];
  for (const line of (text ?? '').split(/\n+/)) {
    if (DISCLAIMER.test(line)) continue;
    let carry = '';
    for (const s of line.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map((x) => x.trim()).filter(Boolean)) {
      const joined = carry ? `${carry} ${s}` : s;
      if (joined.split(/\s+/).length < 4) carry = joined;
      else {
        out.push(joined);
        carry = '';
      }
    }
    if (carry) out.push(carry);
  }
  return out;
}

const stem = (w) => (w.length > 3 ? w.replace(/(ing|ed|es|s)$/, '') : w);

export function tokens(text) {
  const set = new Set();
  for (const raw of (text ?? '').replace(KEY_PATTERN, ' ').toLowerCase().split(/[^a-z0-9%]+/)) {
    if (!raw || raw.length < 2 || STOPWORDS.has(raw) || /^\d/.test(raw)) continue;
    set.add(CONCEPTS[raw] ?? stem(raw));
  }
  return set;
}

// Whether a bigger number is better for this unit in this sentence.
const lowerIsBetter = (unit, sentence) => unit === 'ms' || (unit === 'percent' && BAD_PERCENT.test(sentence));

// Finds numbers that carry a unit, e.g. "50k concurrent users" -> { value: 50000, unit: 'users', bound: 'min' }.
// bound says how the claim is meant: 'min' (at least this much) or 'max' (no more than this).
// An explicit comparison word wins; otherwise the unit decides.
export function quantities(text) {
  const found = [];
  const re = /(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?(?![\w])\s*/g;
  let m;
  while ((m = re.exec(text ?? ''))) {
    const rest = text.slice(re.lastIndex).toLowerCase();
    const unit = UNITS.find(([pattern]) => pattern.test(rest))?.[1];
    if (!unit) continue;
    const before = text.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    const bound = MAX_BOUND.test(before)
      ? 'max'
      : MIN_BOUND.test(before)
        ? 'min'
        : lowerIsBetter(unit, text)
          ? 'max'
          : 'min';
    const multiplier = { k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1;
    found.push({ value: Number(m[1].replace(/,/g, '')) * multiplier, unit, bound, text: m[0].trim() });
  }
  return found;
}

export const references = (text) => [...new Set((text ?? '').match(KEY_PATTERN) ?? [])];

// Certainty of a sentence: hedged wording is low, absolute wording is high.
export function certainty(text) {
  if (HEDGE.test(text)) return { level: 'low', cue: text.match(HEDGE)[0] };
  if (ABSOLUTE.test(text)) return { level: 'high', cue: text.match(ABSOLUTE)[0] };
  return { level: 'medium', cue: null };
}

export const CERTAINTY_RANK = { low: 0, medium: 1, high: 2 };

// A failure sentence whose only numbers are zero ("Error rate 0.0%") is not a failure.
export function isFailure(text) {
  if (!FAILURE.test(text)) return false;
  const nums = (text.match(/\d[\d,.]*/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
  return !(nums.length && nums.every((n) => n === 0));
}

export const isRecovered = (text) => RECOVERED.test(text);
export const isNegated = (text) => NEGATION.test(text);
export const isUntested = (text) => UNTESTED.test(text);
export const isMeasurement = (text) => MEASUREMENT.test(text);
export const isPass = (text) => PASS.test(text);
export const hasClaimVerb = (text) => CLAIM_VERB.test(text);

// Strips citation clutter for display: "(see ECHO-3 and ECHO-4)", "Source: ECHO-3."
export const cleanForDisplay = (text) => {
  const cleaned = text
    .replace(/\s*\((see|per|source:?)\s[^)]*\)/gi, '')
    .replace(/[,;]?\s*\b(see|source:)\s+[A-Z][A-Z0-9_]+-\d+((\s*,\s*|\s+and\s+)[A-Z][A-Z0-9_]+-\d+)*/gi, '')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/[,;:\s]+$/, '')
    .trim();
  return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
};
