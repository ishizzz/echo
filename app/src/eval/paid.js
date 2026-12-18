// One guarded paid model call, shared by the dev evaluation and the live AI audit.
// Claims the attempt once, reserves the worst case on the global ledger, calls once, then settles.
// Never retries: a thrown call keeps the full reservation charged.
import { buildRequest, callModel } from '../llm/extractor.js';
import { LIMITS } from './limits.js';
import { BudgetError, kill, killed, refund, reserve, trustedCost, worstCase } from './budget.js';

// Worst-case cost of one call for this issue, or null if it can't be bounded or is too large.
export function boundFor(issue, model) {
  const request = buildRequest(issue, model, LIMITS.maxOutputTokens);
  const bound = worstCase(request, model);
  if (!bound || bound.inputTokens - 1000 > LIMITS.maxRequestBytes) return null;
  return { request, bound };
}

// Returns { refused } or { result, bound, charged, billing, anomaly }.
export async function paidCall({ issue, model, label, attemptKey, store, env, chat, now = Date.now }) {
  const b = boundFor(issue, model);
  if (!b) return { refused: 'Request is too large or its cost cannot be bounded.' };
  const { request, bound } = b;

  // One attempt per key, claimed atomically, so a retried or duplicate event is never billed twice.
  try {
    await store.set(attemptKey, { at: now() }, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (e) {
    const there = await store.get(attemptKey);
    if (there) throw new BudgetError('Already attempted. Start a new run to call it again.');
    throw new BudgetError(`Could not record the attempt: ${e?.message ?? e}`);
  }

  const reservation = await reserve(store, { usd: bound.usd, label, limits: LIMITS, now: now() });
  if (reservation.refused) return { refused: reservation.refused };
  // Checked again after reserving, in case the switch was flipped meanwhile. The reservation stays charged.
  const offNow = await killed(store, env);
  if (offNow) return { refused: offNow };

  const result = await callModel(issue, { chat, model, request });

  // Refund the unused part only if usage is complete and within the bound. Otherwise keep the worst
  // case charged; usage that breaks the bound also switches paid calls off until someone looks.
  let charged = bound.usd;
  let anomaly = null;
  if (!result.thrown) {
    const actual = trustedCost(result.usage, model, bound);
    if (actual === null) anomaly = `usage missing or outside the reserved bound for ${label}`;
    else {
      charged = actual;
      await refund(store, reservation, actual, label).catch(() => {
        charged = bound.usd;
      });
    }
  }
  if (anomaly) await kill(store, anomaly).catch(() => {});
  const billing = result.thrown ? 'unknown' : anomaly ? 'anomaly' : 'settled';
  return { result, bound, charged, billing, anomaly };
}
