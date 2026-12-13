// LLM-assisted claim extraction. Transport-agnostic: pass any `chat(request) -> response` with the
// @forge/llm request/response shape. In Forge that is `chat` from '@forge/llm'; in tests, a fake.
//
// The model only proposes statements. We assign ids, issue keys, references and the extractor label,
// check every quote and number against the issue, and drop anything invalid. Verdicts are never
// produced here: the deterministic engine decides them from the claims.
import { extractClaims, validateClaim } from '../engine/claim.js';
import { hasClaimVerb, isFailure, isNegated, isObservation, isPass, isTarget, isUntested, quantities, references } from '../engine/text.js';
import { CLAIM_TOOL, TOOL_NAME } from './tool.js';
import { buildMessages, PROMPT_VERSION } from './prompt.js';

// Credits per 1M tokens (Forge LLMs pricing page, checked 2026-12-13). Input credits cost $0.10, output $0.50.
export const PRICING = {
  'claude-haiku-5-5': 5,
  'claude-haiku-4-5-20251001': 10,
  'claude-sonnet-5-5': 20,
  'claude-sonnet-5': 20,
  'claude-sonnet-4-6': 30,
  'claude-opus-5-5': 40,
  'claude-opus-5': 50,
};
const USD_PER_INPUT_CREDIT = 0.1;
const USD_PER_OUTPUT_CREDIT = 0.5;

export function estimateCost({ input_tokens: input = 0, output_tokens: output = 0 } = {}, model) {
  const credits = PRICING[model];
  if (credits === undefined) return null;
  return (input / 1e6) * credits * USD_PER_INPUT_CREDIT + (output / 1e6) * credits * USD_PER_OUTPUT_CREDIT;
}

export const labelFor = (model) => `forge-llm:${model}:${PROMPT_VERSION}`;

const STATEMENT_FIELDS = new Set(Object.keys(CLAIM_TOOL.function.parameters.properties.statements.items.properties));

// "50k" -> 50000, "1,204,331" -> 1204331. null if it is not a plain number.
function parseNumber(text) {
  const m = /^\s*(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?\s*$/.exec(text ?? '');
  if (!m) return null;
  return Number(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1);
}

// Where the model and the rules disagree. Not fatal, but reported: a high rate means one of them is wrong.
function crossCheck(claim) {
  const notes = [];
  const t = claim.text;
  if (claim.kind === 'assertion' && (claim.polarity === 'negated') !== isNegated(t)) notes.push('polarity differs from rules');
  if (claim.kind !== 'target' && claim.kind !== 'limitation' && isTarget(t)) notes.push('rules read a target');
  if (claim.kind !== 'limitation' && isUntested(t)) notes.push('rules read a limitation');
  // Relabeling a claim as a passed measurement is what an obeyed injection would look like.
  if (claim.kind === 'measurement' && hasClaimVerb(t) && !isObservation(t) && !isFailure(t) && !isPass(t)) {
    notes.push('rules read an assertion, not a measurement');
  }
  for (const q of claim.quantities) {
    const r = quantities(t).find((x) => x.value === q.value);
    if (!r) continue;
    if (r.unit !== q.unit) notes.push(`unit ${q.unit} differs from rules (${r.unit})`);
    else if (r.bound !== q.bound || r.strict !== q.strict) notes.push(`bound for ${q.text} differs from rules`);
  }
  return notes;
}

// Turns tool arguments into validated Claims for one issue.
export function toClaims(args, issue, label) {
  const claims = [];
  const rejected = [];
  const warnings = [];
  const refs = references(`${issue.summary ?? ''} ${issue.description ?? ''}`).filter((k) => k !== issue.key);
  const list = Array.isArray(args?.statements) ? args.statements : [];
  if (!Array.isArray(args?.statements)) rejected.push({ reason: 'no statements array', statement: args });

  list.forEach((s, i) => {
    const reasons = [];
    const extra = Object.keys(s ?? {}).filter((k) => !STATEMENT_FIELDS.has(k));
    if (extra.length) reasons.push(`unexpected fields: ${extra.join(', ')}`);
    const qs = Array.isArray(s?.quantities) ? s.quantities : [];
    for (const q of qs) {
      if (typeof q?.number_text !== 'string' || !(s.quote ?? '').includes(q.number_text)) reasons.push(`number "${q?.number_text}" is not in the quote`);
      else if (parseNumber(q.number_text) !== q.value) reasons.push(`value ${q.value} does not match "${q.number_text}"`);
    }
    const claim = {
      id: `${issue.key}#llm${i + 1}`,
      issueKey: issue.key,
      field: s?.field,
      text: s?.quote,
      kind: s?.kind,
      polarity: s?.polarity,
      quantities: qs.map((q) => ({ value: q.value, unit: q.unit, bound: q.bound, strict: q.strict, text: q.number_text })),
      certainty: s?.certainty,
      outcome: s?.kind === 'measurement' ? (s?.outcome ?? null) : null,
      refs,
      extractor: label,
      about: s?.about,
    };
    if (claim.about && claim.about.subject == null) delete claim.about;
    reasons.push(...validateClaim(claim, issue));
    if (reasons.length) rejected.push({ reason: reasons.join('; '), statement: s });
    else {
      claims.push(claim);
      for (const w of crossCheck(claim)) warnings.push({ id: claim.id, warning: w });
    }
  });
  return { claims, rejected, warnings };
}

// Calls the model once for one issue. Returns the raw tool arguments plus usage and timing, or an error.
export async function callModel(issue, { chat, model, maxTokens = 4000 }) {
  const started = Date.now();
  try {
    const response = await chat({
      model,
      messages: buildMessages(issue),
      tools: [CLAIM_TOOL],
      tool_choice: { type: 'function', function: { name: TOOL_NAME } },
      max_completion_tokens: maxTokens,
    });
    const choice = response?.choices?.[0];
    const call = choice?.message?.tool_calls?.find((c) => c.function?.name === TOOL_NAME);
    const raw = call?.function?.arguments;
    const args = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {
      args: args ?? null,
      error: args ? null : `no ${TOOL_NAME} call (finish_reason ${choice?.finish_reason ?? 'unknown'})`,
      usage: response?.usage ?? null,
      ms: Date.now() - started,
    };
  } catch (err) {
    return { args: null, error: String(err?.message ?? err), usage: null, ms: Date.now() - started };
  }
}

// Runs the model over a few issues, one at a time, and returns a run record that can be saved and replayed.
export async function recordRun(issues, { chat, model, maxTokens }) {
  const run = { model, promptVersion: PROMPT_VERSION, startedAt: new Date().toISOString(), issues: {} };
  for (const issue of issues) run.issues[issue.key] = await callModel(issue, { chat, model, maxTokens });
  return run;
}

// A synchronous extractor over a recorded run, for auditIssues. Issues whose call failed fall back to
// the rule-based extractor, and say so in each claim's `extractor` field.
export function replayExtractor(run, { fallback = extractClaims } = {}) {
  const label = labelFor(run.model);
  const report = { rejected: [], warnings: [], fallbacks: [] };
  const extractor = (issue) => {
    const entry = run.issues[issue.key];
    if (!entry?.args) {
      report.fallbacks.push({ key: issue.key, error: entry?.error ?? 'not in run' });
      return fallback(issue);
    }
    const { claims, rejected, warnings } = toClaims(entry.args, issue, label);
    report.rejected.push(...rejected.map((r) => ({ key: issue.key, ...r })));
    report.warnings.push(...warnings);
    return claims;
  };
  return { extractor, report };
}

// Totals for a run: tokens, estimated cost, latency.
export function runCost(run) {
  const entries = Object.values(run.issues);
  const usage = entries.reduce(
    (a, e) => ({ input_tokens: a.input_tokens + (e.usage?.input_tokens ?? 0), output_tokens: a.output_tokens + (e.usage?.output_tokens ?? 0) }),
    { input_tokens: 0, output_tokens: 0 }
  );
  const ms = entries.map((e) => e.ms).sort((a, b) => a - b);
  return {
    calls: entries.length,
    errors: entries.filter((e) => e.error).length,
    ...usage,
    usd: estimateCost(usage, run.model),
    msTotal: ms.reduce((a, b) => a + b, 0),
    msMedian: ms.length ? ms[Math.floor(ms.length / 2)] : 0,
    msMax: ms.at(-1) ?? 0,
  };
}
