# Engine v2: bounded improvement plan (proposal, not implemented)

> **Status (December 19, 2026):** implemented. Engine v2 is the evidence engine behind all three execution paths in 2.1.0. This plan is kept as written; for results see [evaluation.md](evaluation.md), and for the current design see [architecture.md](architecture.md).

v1 (`freeze-sonnet-hybrid-v1`) and the original held-out results (`heldout-p1-results`, bb78328) stay unchanged. The held-out set is now **exposed development data**. Numbers on it below are diagnostics, not independent performance.

## Approach

- **Separate module.** v2 lives in `app/src/engine-v2/`: new `extract.js`, `match.js`, `evidence.js` and `index.js`. It imports the unchanged v1 `text.js`, `claim.js` and `provenance.js`.
- **v1 stays reproducible.** Frozen hashes, the held-out scorer and the recorded v1 run keep working as before.
- **Version and cache.** The product switches to v2 with a new `PIPELINE` string, so AI cache keys change automatically.
- **Scoring.** The scorers take `--engine v1|v2`.

## Prototype diagnostics

Prototype in a scratch copy, run on saved outputs only, with no paid calls. Verdicts correct:

| Switch | Dev rules | Dev Sonnet | Dev hybrid | Exposed rules | Exposed Sonnet | Exposed hybrid |
|---|---|---|---|---|---|---|
| v1 | 8/11 | 9/11 | 10/11 | 7/19 | 10/19 | 9/19 |
| retrieve | = | = | = | 9 | 12 | 11 |
| verified | = | = | = | = | 11 | 10 |
| rate | = | = | = | = | = | 10 |
| negative | = | = | = | = | 11 | 10 |
| strict, failure, conservative alone | = | = | = | = | = | = |
| all | 8/11 | 9/11 | 10/11 | 9/19 | 14/19 | 14/19 |

- **Existing tests:** 2 of 112 app tests change by design (negated statements are now audited; recovered-failure handling). All 20 scripts tests pass.
- **Still wrong under v2:**
  - Search p95: Sonnet extracts the claim as a target.
  - Invoice parity: the evidence shares no words with the claim.
  - Offline iOS: Sonnet extracts the customer report as an assertion.
  - Login 5,000: Sonnet merges three statements into one.
  - Crash-free: unverified instead of unsupported, a safer error than the v1 contradiction.

## Improvements

### 1. Project-wide evidence retrieval
- **What:** attach an evidence issue when any of its statements is compatible with a claim statement. No Jira link or similarity threshold is needed.
  - **Numeric claims:** same unit, no clash in metric, statistic, scope or denominator, and at least one shared subject word.
  - **Claims without numbers:** a pass or fail result sharing at least two subject words.
  - Statement profiles use the model's `about` fields where present.
- **Effort:** 2.5 h.
- **Risks:**
  - Wrong attachments in large or noisy projects (lower precision).
  - Extra comparisons: up to 50 issues is about 2,500 pairs, negligible.
  - No help when the wording differs entirely (invoice parity); that would need embeddings, which are out of scope.
- **Tests:**
  - tax and A/B fixtures attach
  - same unit with a different subject does not attach
  - "crash-free users" does not attach to a sessions claim
  - an unrelated project issue with the same unit does not attach
  - v1 output unchanged

### 2. Strict compatibility (subject, metric, statistic, scope, unit, denominator)
- **What:** the same compatibility function decides both retrieval and comparison. It adds denominator nouns (sessions, users, devices, requests, accounts, records…) as a metric qualifier.
- **Effort:** 1 h, shared with #1.
- **Risks:**
  - An incomplete denominator list.
  - Over-rejection gives more unverified verdicts.
- **Tests:** denominator clash, statistic clash (p95 vs avg), scope clash (staging vs production), unit mismatch.

### 3. No contamination from unrelated failures in the same issue
- **What:** a failure or retried failure counts only if its own statement cites a claiming issue or shares at least two subject words with the claim. Today any shared word anywhere in the issue is enough.
- **Effort:** 1 h.
- **Risks:**
  - A real failure described in different words is missed, giving fewer contradictions. The citation rule mitigates this.
- **Tests:**
  - TM-5-style crash repro next to an unrelated rate
  - a flaky connector retry next to a latency claim stays supported
  - a cited failure still contradicts
  - the Azure "0 of 12 passed" failure still contradicts

### 4. Restated "verified" numbers are not measurements
- **What:** a measurement that cites another issue, only repeats that issue's claimed number, and has no method words (measured, benchmark, suite, run, p95, dashboard…) is reclassified as a restatement.
- **Effort:** 1 h.
- **Risks:** a genuine test report that repeats the exact claimed value, cites the claim and uses no method word gets demoted.
- **Tests:**
  - "cold start verified at 1,800 ms (see TM-3)" becomes a restatement
  - "measured at 240 ms (see EVAL-6)" stays a measurement
  - an uncited exact match stays a measurement

### 5. Conservative handling of conflicting or insufficient evidence
- **What:**
  - **(a) Observed rates:** a percent measured below an "at least" claim is a miss, contradicted. Capacity units (rps, users, records) stay partial, i.e. not tested that high.
  - **(b) Retried failures:** a relevant retried failure gives unverified, not supported.
  - **(c) No pass:** a claim without numbers, with no explicit pass and no linked or relevant evidence, gives unverified.
  - Conflicting evidence keeps today's ambiguous→unverified rule.
- **Effort:** 1.5 h.
- **Risks:**
  - (a) could misread a percent that is headroom rather than an observed rate.
  - (c) was neutral on all data and is the most likely to cost correct Supported verdicts. The first prototype version lost 2 dev claims until it was restricted to relevant evidence.
- **Tests:**
  - 91% vs at least 98% gives contradicted
  - 6,500 vs 8,000 records/s stays unverified
  - a relevant timeout-then-rerun gives unverified
  - an unrelated flaky retry stays supported

### 6. Negative claims
- **What:** negative-only claims ("doesn't store TOTP secrets in plaintext") are audited.
  - An explicit, relevant pass gives supported.
  - A relevant failure gives contradicted.
  - Otherwise unsupported.
  - The UI labels them "Negative claim".
- **Effort:** 1.5 h, including UI and display model.
- **Risks:** polarity confusion, e.g. a "plaintext found: 0" style check. Restricting support to explicit pass outcomes keeps this conservative.
- **Tests:**
  - MFA fixture gives supported
  - a negative claim with a relevant failure gives contradicted
  - no evidence gives unsupported, not missing
  - a negative claim alongside an affirmed one stays a dispute (v1 behaviour)

## Not in scope

- **Extraction fixes:** targets misread as claims, merged statements, customer reports read as assertions. These need prompt changes, which means new paid evaluation.
- Semantic or embedding retrieval.
- Any new paid run.

## Wiring, regression and docs (2 h)

- v2 module, `PIPELINE` bump and resolvers.
- Regenerate the recorded demo from the same saved Sonnet outputs through v2, labelled v2.
- Scorers gain `--engine`.
- Write up v1 vs v2 on dev and exposed data, labelled as non-independent.

## Total and schedule

About 10.5 h.

| Day | Work |
|---|---|
| Sat Dec 19 | v2 (#1–#6, wiring, tests) |
| Sun Dec 20 | Live AI integration test and UI polish |
| Mon Dec 21 | Docs and submission video |
| Tue Dec 22 | Buffer and submit |

- **Fallback:** if the timebox is exceeded, ship #1–#4 plus 5a and defer #6 and 5b/5c. That subset gave hybrid 13/19 in the prototype.
