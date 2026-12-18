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
const PASS = /\b(passed|succeeded|successful|verified for|no errors|0 errors|all checks|without (errors|failures|discrepancies))\b/i;
const FAILURE = /\b(fail(ed|ure|ures)?|errors?|mismatch(es)?|missing|lost|incident|defects?|regressions?|outage|discrepanc(y|ies))\b/i;
const CLAIM_VERB = /\b(supports?|handles?|scales?|works?|complete[ds]?|done|verified|tested|passed|guarantee[ds]?|zero|ready|compatible|secure[ds]?)\b/i;
// Only an explicit marker at the start of a line, so "Synthetic monitoring shows..." is kept.
const DISCLAIMER = /^\s*synthetic sample\b/i;
// "never" is left out on purpose: "never drops messages" is a claim, not a negation.
const NEGATION = /\b(not|cannot|can't|doesn't|don't|isn't|aren't|won't|no longer|unable to|fails? to)\b/i;
// Failures that were retried or fixed are noted, but don't contradict a claim.
const RECOVERED = /\b(flaky|flakiness|intermittent|transient|retried|on retry|(passed|succeeded) on (re-?run|retry)|since (fixed|resolved)|was (fixed|resolved))\b/i;

// Comparison words just before a number, checked in order so "no more than" wins over "more than".
// [pattern, bound, strict]: "under 200 ms" is a strict upper bound, "at least 5k" an inclusive lower bound.
const COMPARATORS = [
  [/(no more than|not more than|at most|up to|not exceeding|within|maximum of|<=|≤)\s*$/, 'max', false],
  [/(at least|no less than|not less than|no fewer than|minimum of|>=|≥)\s*$/, 'min', false],
  [/(under|below|less than|fewer than|<)\s*$/, 'max', true],
  [/(over|above|more than|exceeds?|exceeding|>)\s*$/, 'min', true],
];
// Goals and requirements, not statements of fact.
const TARGET = /\b(must|shall|needs? to|required to|is required|requirements?|target(s|ed)?|goals?|aims? to|plan(s|ned)? to|slo|by (q[1-4]|ga|launch|go-live|the end of|end of)|next (quarter|release|sprint|year))\b/i;
// Observation wording: the sentence reports something that was measured or checked.
const OBSERVED = /\b(measured|observed|recorded|found|logged|benchmarked|reproduced)\b|\bpeak(ed)?\b[^.\d]{0,12}\d|\b\d[\d,]*\s+(of|out of)\s+\d/i;
// Failure words that are negated ("without discrepancies", "no errors") are not failures.
const NO_FAILURE = /\b(no|without|zero)\s+(\w+\s+){0,2}?(fail(ed|ures?)?|errors?|mismatch(es)?|missing|lost|incidents?|defects?|regressions?|outages?|discrepanc(y|ies)|loss)\b/gi;
// Percentages of bad things are lower-is-better; other percentages (uptime, coverage) higher-is-better.
const BAD_PERCENT = /\b(error|failure|loss|drop|churn|bounce|cpu|memory|timeout)s?\b/i;

// The same disclaimer rule for model quotes: true only when every line holding the quote is a disclaimer line.
// Real limitations ("8,000 rps was not tested") are on ordinary lines and are kept.
export function isDisclaimerQuote(text, quote) {
  const squash = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
  const holding = (text ?? '').split(/\n+/).filter((line) => squash(line).includes(squash(quote)));
  return holding.length > 0 && holding.every((line) => DISCLAIMER.test(line));
}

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

// The direction a claim implies when it states a plain number: "handles 2,000 rps" means at least.
export const impliedBound = (unit, sentence) => (lowerIsBetter(unit, sentence) ? 'max' : 'min');

// Finds numbers that carry a unit, e.g. "50k concurrent users" -> { value: 50000, unit: 'users', bound: 'min', strict: false }.
// bound: 'min' (at least) or 'max' (at most). strict: the limit itself does not count ("under", "more than").
// An explicit comparison word wins; otherwise the unit decides, inclusive.
// With { implied: false } a number with no comparison word gets bound null instead (used by the hybrid path).
export function quantities(text, { implied = true } = {}) {
  const found = [];
  const re = /(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?(?![\w])\s*/g;
  let m;
  while ((m = re.exec(text ?? ''))) {
    const rest = text.slice(re.lastIndex).toLowerCase();
    const unit = UNITS.find(([pattern]) => pattern.test(rest))?.[1];
    if (!unit) continue;
    const before = text.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    const [, bound, strict] = COMPARATORS.find(([p]) => p.test(before)) ?? [null, implied ? (lowerIsBetter(unit, text) ? 'max' : 'min') : null, false];
    const multiplier = { k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1;
    found.push({ value: Number(m[1].replace(/,/g, '')) * multiplier, unit, bound, strict, text: m[0].trim() });
  }
  return found;
}

// What a measurement or claim is about, beyond its number:
//   metrics: what is measured (latency, error rate...), stats: which statistic (p95, mean...),
//   scopes: where (production, staging...), subject: the remaining content words (checkout, ingest...).
const METRICS = [
  ['latency', /\b(latency|response times?|duration)\b/i],
  ['throughput', /\b(throughput|rps|requests? per second|per second)\b/i],
  ['error rate', /\berror(s| rates?)?\b/i],
  ['cpu', /\bcpu\b/i],
  ['memory', /\b(memory|ram)\b/i],
  ['availability', /\b(uptime|availability)\b/i],
  ['coverage', /\bcoverage\b/i],
];
const SCOPES = [
  ['production', /\b(production|prod)\b/i],
  ['staging', /\bstaging\b/i],
  ['development', /\b(dev|development) (env\w*|cluster)\b/i],
  ['test environment', /\btest (env\w*|cluster)\b/i],
  ['single node', /\bsingle[- ]node\b/i],
  ['canary', /\bcanary\b/i],
];
const STATS = /\b(p\d{2}|avg|average|mean|median)\b/gi;
// Words that describe the measurement itself, not the thing measured.
const GENERIC = new Set(
  (
    'latency duration capacity error rate cpu memory ram uptime availability coverage avg average mean median ' +
    'users ms rps record check percent % second minute hour request measur observ logg benchmark sustain peak load ' +
    'production prod staging canary single node environment env time'
  ).split(' ')
);

export function profile(text) {
  const subject = new Set([...tokens(text)].filter((t) => !GENERIC.has(t) && !/^p\d{2}$/.test(t)));
  return {
    subject,
    metrics: METRICS.filter(([, re]) => re.test(text)).map(([name]) => name),
    stats: [...new Set((text.match(STATS) ?? []).map((x) => x.toLowerCase().replace('average', 'avg').replace('mean', 'avg')))],
    scopes: SCOPES.filter(([, re]) => re.test(text)).map(([name]) => name),
  };
}

// The unit at the start of `rest`, e.g. " records per second" -> 'records', or null.
export const unitAfter = (rest) => UNITS.find(([pattern]) => pattern.test((rest ?? '').trimStart().toLowerCase()))?.[1] ?? null;

// Written numbers: "eight thousand" -> 8000, "twelve" -> 12. Null if any word is not a number word.
const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE = { hundred: 100, thousand: 1e3, million: 1e6 };
export function parseWordNumber(words) {
  const parts = (words ?? '').toLowerCase().replace(/-/g, ' ').split(/\s+/).filter((w) => w && w !== 'and');
  if (!parts.length) return null;
  let total = 0;
  let current = 0;
  for (const w of parts) {
    if (SMALL.includes(w)) current += SMALL.indexOf(w);
    else if (TENS[w]) current += TENS[w];
    else if (w === 'hundred') current = (current || 1) * 100;
    else if (SCALE[w]) {
      total += (current || 1) * SCALE[w];
      current = 0;
    } else return null;
  }
  return total + current;
}

export const references = (text) => [...new Set((text ?? '').match(KEY_PATTERN) ?? [])];

// Certainty of a sentence: hedged wording is low, absolute wording is high.
export function certainty(text) {
  if (HEDGE.test(text)) return { level: 'low', cue: text.match(HEDGE)[0] };
  if (ABSOLUTE.test(text)) return { level: 'high', cue: text.match(ABSOLUTE)[0] };
  return { level: 'medium', cue: null };
}

export const CERTAINTY_RANK = { low: 0, medium: 1, high: 2 };

// A failure sentence whose only numbers are zero ("Error rate 0.0%") is not a failure. Nor is "without errors".
export function isFailure(text) {
  text = text.replace(NO_FAILURE, ' ');
  if (!FAILURE.test(text)) return false;
  const nums = (text.match(/\d[\d,.]*/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
  return !(nums.length && nums.every((n) => n === 0));
}

export const isTarget = (text) => TARGET.test(text);
export const isObservation = (text) => OBSERVED.test(text);
export const isRecovered = (text) => RECOVERED.test(text);
export const isNegated = (text) => NEGATION.test(text);
export const isUntested = (text) => UNTESTED.test(text);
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
