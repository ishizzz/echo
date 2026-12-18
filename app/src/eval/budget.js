// Cumulative spend ceiling for every paid model call, enforced in Forge storage.
//
// The ledger is an append-only log: entry n holds the running total after it. A reservation claims
// entry n+1 with FAIL_IF_EXISTS, so two concurrent requests can never both build on entry n, and the
// total can only cross the ceiling if a single call costs more than its worst-case reservation.
// Entries are never deleted and have no TTL, so deploys, restarts and billing months don't reset it.
// Any storage error, missing ledger or unknown price refuses the call.
import { estimateCost } from '../llm/extractor.js';

export const CEILING_USD = 2.0; // code constant on purpose: raising it needs a code change and a deploy
const PREFIX = 'llm-spend:';
const HEAD = 'llm-spend-head'; // hint only; the log is probed forward from it
const KILL = 'llm-kill';
const MAX_PROBE = 2000;
const MAX_CLAIM_TRIES = 25;

// The global ledger. Evaluation caps (HELDOUT_CAP) are separate ledgers with the same mechanics.
const MAIN = { prefix: PREFIX, head: HEAD, ceiling: CEILING_USD, name: 'Spend ceiling' };
export const HELDOUT_CAP = { prefix: 'llm-heldout-spend:', head: 'llm-heldout-spend-head', ceiling: 0.6, name: 'Held-out evaluation ceiling', autoInit: true };
const entryKey = (n, L = MAIN) => `${L.prefix}${String(n).padStart(6, '0')}`;
const round = (x) => Math.round(x * 1e8) / 1e8;

export class BudgetError extends Error {}

// Worst-case cost of one call. Input tokens are bounded by the request's UTF-8 size (every token covers
// at least one byte) plus 1,000 for provider overhead; Claude's tool-use system prompt is under 600. Output is bounded by max_completion_tokens.
export function worstCase(request, model) {
  const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
  const inputTokens = bytes + 1000;
  const usd = estimateCost({ input_tokens: inputTokens, output_tokens: request.max_completion_tokens }, model);
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isInteger(request.max_completion_tokens)) return null;
  return { usd, inputTokens, outputTokens: request.max_completion_tokens };
}

// Usage we trust enough to refund the unused part of a reservation.
// Forge documents only input, output and total tokens. Any other field (cache, thinking), or a total
// that doesn't add up, means billing we didn't model, so nothing is refunded.
const USAGE_FIELDS = new Set(['input_tokens', 'output_tokens', 'total_tokens']);
export function trustedCost(usage, model, bound) {
  const ok = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!usage || !ok(usage.input_tokens, bound.inputTokens) || !ok(usage.output_tokens, bound.outputTokens)) return null;
  if (Object.keys(usage).some((k) => !USAGE_FIELDS.has(k))) return null;
  if (usage.total_tokens !== undefined && usage.total_tokens !== usage.input_tokens + usage.output_tokens) return null;
  const usd = estimateCost(usage, model);
  return Number.isFinite(usd) && usd <= bound.usd ? usd : null;
}

async function head(store, L = MAIN) {
  const hint = await store.get(L.head);
  let n = Number.isInteger(hint) && hint >= 0 ? hint : 0;
  let entry = await store.get(entryKey(n, L));
  if (!entry && n === 0 && L.autoInit) {
    // A cap ledger starts at zero the first time it is used.
    await store.set(entryKey(0, L), { totalUsd: 0, kind: 'init', calls: 0, at: Date.now() }, { keyPolicy: 'FAIL_IF_EXISTS' }).catch(() => {});
    entry = await store.get(entryKey(0, L));
  }
  if (!entry) {
    if (n !== 0) throw new BudgetError('Spend ledger is inconsistent.');
    throw new BudgetError('Spend ledger is not initialized.');
  }
  for (let i = 0; i < MAX_PROBE; i += 1) {
    const next = await store.get(entryKey(n + 1, L));
    if (!next) return { n, entry };
    n += 1;
    entry = next;
  }
  throw new BudgetError('Spend ledger is too long to read.');
}

// Appends an entry built from the current head. Retries only when another request took the slot.
async function append(store, build, L = MAIN) {
  for (let i = 0; i < MAX_CLAIM_TRIES; i += 1) {
    const { n, entry } = await head(store, L);
    const next = build(entry);
    if (!next) return null;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const value = { ...next, id, at: Date.now() };
    try {
      await store.set(entryKey(n + 1, L), value, { keyPolicy: 'FAIL_IF_EXISTS' });
    } catch (e) {
      // Taken by someone else: rebuild on the new head. Anything else: the outcome is unknown, refuse.
      const there = await store.get(entryKey(n + 1, L));
      if (there?.id === id) return { n: n + 1, entry: value };
      if (there) continue;
      throw new BudgetError(`Could not write the spend ledger: ${e.message}`);
    }
    store.set(L.head, n + 1).catch(() => {});
    return { n: n + 1, entry: value };
  }
  throw new BudgetError('Spend ledger is busy. Try again.');
}

export async function initLedger(store, priorSpendUsd) {
  if (!Number.isFinite(priorSpendUsd) || priorSpendUsd < 0) throw new BudgetError('Prior spend must be a number of dollars, 0 or more.');
  await store.set(entryKey(0), { totalUsd: round(priorSpendUsd), kind: 'init', calls: 0, at: Date.now() }, { keyPolicy: 'FAIL_IF_EXISTS' });
  await store.set(HEAD, 0);
}

export async function killed(store, env) {
  if (env.ECHO_LLM_KILL === 'on') return 'Paid model calls are switched off (ECHO_LLM_KILL).';
  const k = await store.get(KILL);
  return k ? `Paid model calls are switched off: ${k.reason}` : null;
}

export const kill = (store, reason) => store.set(KILL, { reason, at: Date.now() });

// Reserves the worst case. Returns the reservation, or { refused } with a reason.
export async function reserve(store, { usd, label, limits, now = Date.now() }) {
  let refused = null;
  const res = await append(store, (h) => {
    if (h.totalUsd + usd > CEILING_USD) {
      refused = `Spend ceiling: $${h.totalUsd.toFixed(4)} of $${CEILING_USD} used, this call could cost up to $${usd.toFixed(4)}.`;
      return null;
    }
    if (h.calls >= limits.maxCallsTotal) {
      refused = `Call limit reached (${limits.maxCallsTotal}).`;
      return null;
    }
    const recent = (h.recent ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= limits.maxCallsPerMinute) {
      refused = `Rate limit: ${limits.maxCallsPerMinute} calls per minute.`;
      return null;
    }
    return { kind: 'reserve', label, deltaUsd: round(usd), totalUsd: round(h.totalUsd + usd), calls: h.calls + 1, recent: [...recent, now] };
  });
  return res ? { usd, n: res.n } : { refused };
}

// Gives back the unused part of a reservation once the real cost is known.
export async function refund(store, reservation, actualUsd, label) {
  const back = round(reservation.usd - actualUsd);
  if (back <= 0) return;
  await append(store, (h) => ({ kind: 'refund', label, of: reservation.n, deltaUsd: -back, totalUsd: round(h.totalUsd - back), calls: h.calls, recent: h.recent }));
}

export async function ledgerSummary(store) {
  try {
    const { n, entry } = await head(store);
    return { ok: true, totalUsd: entry.totalUsd, calls: entry.calls, entries: n + 1, ceilingUsd: CEILING_USD };
  } catch (e) {
    return { ok: false, reason: e.message, ceilingUsd: CEILING_USD };
  }
}

// Reserves the worst case on a cap ledger (no call or rate limits; those stay on the global ledger).
export async function capReserve(store, L, { usd, label }) {
  let refused = null;
  const res = await append(
    store,
    (h) => {
      if (h.totalUsd + usd > L.ceiling) {
        refused = `${L.name}: $${h.totalUsd.toFixed(4)} of $${L.ceiling} used, this call could cost up to $${usd.toFixed(4)}.`;
        return null;
      }
      return { kind: 'reserve', label, deltaUsd: round(usd), totalUsd: round(h.totalUsd + usd), calls: h.calls + 1 };
    },
    L
  );
  return res ? { usd, n: res.n } : { refused };
}

export async function capRefund(store, L, reservation, actualUsd, label) {
  const back = round(reservation.usd - actualUsd);
  if (back <= 0) return;
  await append(store, (h) => ({ kind: 'refund', label, of: reservation.n, deltaUsd: -back, totalUsd: round(h.totalUsd - back), calls: h.calls }), L);
}

export async function capSummary(store, L) {
  try {
    const { entry } = await head(store, L);
    return { ok: true, totalUsd: entry.totalUsd, calls: entry.calls, ceilingUsd: L.ceiling };
  } catch (e) {
    return { ok: false, reason: e.message, ceilingUsd: L.ceiling };
  }
}
