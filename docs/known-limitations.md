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

## Fixed: an unrelated measurement could support a claim through the unit phrase alone

Found by the Larkspur demo workspace. In LARK-6, the marketing-site test "Peak load: 80,000 concurrent users." supported "Platform scales to 50,000 concurrent users". The only tie was "concurrency", taken from the unit phrase itself.

**Fix** (`app/src/engine-v2/attribution.js`): measured statements are attributed to a system in this order:

1. the statement's own subject
2. a single test description in the same issue
3. the issue summary

If none of these resolves it, the statement is ambiguous and can't support a claim. Unit and measure words ("concurrent", "throughput") and environment words never count as a subject. A sentence such as "X was not part of this test" excludes X and overrides any inferred match. Attribution is used only for comparing numbers; pass/fail outcomes still need the statement's own words.

**Remaining limits of the heuristic:**

- "Unambiguous" is judged by wording: a test sentence naming several systems ("Platform and search load tests"), or more than one test description in the issue. An issue describing two systems in some other way could still be attributed to the first one.
- Exclusions are recognized for "was not part of", "not included in", "not covered by", "out of scope" and "excluded from". They apply only when the excluded words match the claim's words. For example, "the Larkspur application" excludes a claim that also says "Larkspur" or "application".
- A measurement that names no system anywhere counts only when the claim's issue cites or links it.

## Rule extractor coverage

- `The new dashboard loads in under 2 seconds.` is not extracted as a claim ("loads" is not a claim verb), so its contradiction by a 2.8 s LCP measurement is missed.
- Ordinary sentences containing words like "support" or "done" can be extracted as claims. Larkspur examples: `Needs review from product marketing and support.` (LARK-27), `Remove flags that have been at 100% for more than 30 days…` (LARK-28), `Show admins the last 7 days of webhook deliveries…` (LARK-29).
- Instructional text is flagged as claims. On a new Jira site, the rule extractor flagged instructional sentences from Jira's automatically created onboarding issues. In Larkspur, it flagged review requests and task instructions (LARK-27, 28, 29, above) as Unsupported claims. These are false positives; the fix belongs in extraction and is deferred.
- Duplicate capacity group (seen in the Larkspur acceptance run): LARK-3 explicitly cites LARK-2, but the extractor groups the LARK-2 estimate as a separate claim. The UI therefore labels LARK-3 "Earliest grouped claim" rather than the origin.
- Duplicate estimate grouping: a hedged estimate ("should handle roughly 50,000 concurrent users", LARK-2) is listed as its own claim instead of as the origin of the chain it starts (LARK-3 → LARK-23 → LARK-30). Both get the same verdict, but the provenance view shows the chain starting at LARK-3.

The AI extractor is meant to cover these cases; the rule-based audit is a fallback.

## Observed in the live AI test (AIT, December 2026)

- **Disclaimer sentences extracted as claims.** Notices in issue text, such as the demo data's synthetic-result disclaimer, can be extracted as claims and audited. They are false positives. Extraction is frozen, so this is not fixed; review such findings by hand.
- **Test scope versus production scope.** Echo checks that a measurement is about the same system and the same quantity as the claim. It does not check that the test environment matches the deployment the claim is about. For example, a load test on a 6-node perf environment counts as evidence for a claim about the 12-node production cluster. A verdict can be Supported while the test conditions still differ from production; the next step and the validation task ask for a test "under the conditions the claim states", but the verdict itself does not flag the difference.

Related: [architecture.md](architecture.md), [evaluation.md](evaluation.md).
