// One guarded paid model call, shared by the dev evaluation and the live AI audit.
// Reserves the worst case (any cap, then the global ledger), claims the attempt once, calls once, settles.
// Never retries: a thrown call keeps the full reservation charged.
import { buildRequest, callModel } from '../llm/extractor.js';
import { LIMITS } from './limits.js';
import { BudgetError, capRefund, capReserve, kill, killed, refund, reserve, trustedCost, worstCase } from './budget.js';

// Worst-case cost of one call for this issue, or null if it can't be bounded or is too large.
export function boundFor(issue, model) {
  const request = buildRequest(issue, model, LIMITS.maxOutputTokens);
  const bound = worstCase(request, model);
  if (!bound || bound.inputTokens - 1000 > LIMITS.maxRequestBytes) return null;
  return { request, bound };
}

// Returns { refused } or { result, bound, charged, billing, anomaly }.
// `cap`: an optional extra ceiling (e.g. HELDOUT_CAP), reserved before the global ledger.
export async function paidCall({ issue, model, label, attemptKey, store, env, chat, cap = null, now = Date.now }) {
  const b = boundFor(issue, model);
  if (!b) return { refused: 'Request is too large or its cost cannot be bounded.' };
  const { request, bound } = b;

  const capHold = cap ? await capReserve(store, cap, { usd: bound.usd, label }) : null;
  if (capHold?.refused) return { refused: capHold.refused, capReached: true };
  const reservation = await reserve(store, { usd: bound.usd, label, limits: LIMITS, now: now() });
  // Until the attempt is claimed no call can happen, so reservations can be given back in full.
  const release = async () => {
    if (capHold) await capRefund(store, cap, capHold, 0, label).catch(() => {});
    if (!reservation.refused) await refund(store, reservation, 0, label).catch(() => {});
  };
  if (reservation.refused) {
    await release();
    return { refused: reservation.refused };
  }

  // One attempt per key, claimed atomically after reserving, so a retried or duplicate request is never
  // billed twice, and a refused one (rate limit, ceiling) can still be resumed later.
  try {
    await store.set(attemptKey, { at: now() }, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (e) {
    await release();
    const there = await store.get(attemptKey);
    if (there) throw new BudgetError('Already attempted. Start a new run to call it again.');
    throw new BudgetError(`Could not record the attempt: ${e?.message ?? e}`);
  }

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
      if (capHold) await capRefund(store, cap, capHold, actual, label).catch(() => {});
    }
  }
  if (anomaly) await kill(store, anomaly).catch(() => {});
  const billing = result.thrown ? 'unknown' : anomaly ? 'anomaly' : 'settled';
  return { result, bound, charged, billing, anomaly };
}
