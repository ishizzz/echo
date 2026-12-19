# Known limitations

Limitations found during development that are documented, not fixed, because of the Codegeist feature freeze.

## Subject extraction can pick an outcome word as the subject (engine v2)

**Where:** `app/src/engine-v2/qualify.js`, head-subject check. The rule extractor's profile (`app/src/engine/text.js`, frozen v1) can name the outcome word as a sentence's head subject when the sentence starts with a generic test noun.

**Example (rule-based audit):**

- Claim: `Capacity: verified. Platform scales to 50,000 concurrent users.`
- Evidence in another issue: `Load test passed: 60,000 concurrent users with error rate 0.1%.`
- Result: **Not verified**, and the evidence is listed under "Considered, not counted" with the reason `about pass, not platform or system or faq or back`.

The evidence is rejected because its head subject reads as "pass", which doesn't match the claim's subject ("platform"). A person would read it as a load test of the same system.

**Works today:** evidence that names the system under test, for example `Cluster load test in the test environment: peak load 60,000 concurrent users sustained for 30 minutes, error rate 0.1%.` That gives **Supported**.

**Impact:** fails safe. It produces Not verified instead of a false Supported, but it can under-count real evidence written in this style.

**Status:** not fixed. The candidate fix is to exclude outcome words (passed, failed, succeeded) from head-subject selection, which needs its own regression tests and a full saved-dataset comparison.

## Unrelated measurement can support a claim through the unit phrase alone (engine v2) — false Supported

**Found by:** the Release 2.4 demo workspace (`docs/demo-workspace.md`), rule-based audit.

**Example:**

- Claim: `Capacity: verified. Platform scales to 50,000 concurrent users.`
- Evidence: LARK-6, "Marketing site launch-day load test". It reads `Marketing site (static pages on the CDN) load test before the 2.4 announcement.` / `Peak load: 80,000 concurrent users. p95 latency 95 ms.` / `This covers the public website only. The Larkspur application was not part of this test.`
- Result: **Supported**, with the reason `same unit (users); subject: concurrency; statistic: p95`.

**Root cause:** qualification looks only at the measured sentence (`Peak load: 80,000 concurrent users.`). That sentence has no system subject of its own, so the only subject tie is "concurrency", which comes from the unit phrase "concurrent users" itself. The issue's summary, the sentence naming the system under test, and the explicit exclusion ("was not part of this test") are all ignored. The real platform test (LARK-5) also qualifies only through "concurrency".

**Impact:** a false Supported, the most serious error type. Without LARK-6 the flagship flow behaves correctly: Not verified at 30,000 users, then Supported after the follow-up report at 55,000.

**Status:** not fixed. Waiting on a decision.

## Rule extractor coverage

- `The new dashboard loads in under 2 seconds.` is not extracted as a claim ("loads" is not a claim verb), so its contradiction by a 2.8 s LCP measurement is missed.
- Ordinary sentences containing words like "support" or "done" can be extracted as claims (`Needs review from product marketing and support.`).

The AI extractor is meant to cover these cases; the rule-based audit is a fallback.
