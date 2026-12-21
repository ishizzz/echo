# LLM extraction with Forge LLMs

> **Status (December 19, 2026):** historical design note, kept as written. Models have since been called: the development evaluation, the held-out run (48 calls) and a controlled live test. The current design is in [architecture.md](architecture.md) and the results are in [evaluation.md](evaluation.md).

Status: v4.0.0, with the `llm` module and `storage:app`, is deployed to development. **No model has been called yet.**

## Design

```
issue ──► buildMessages (prompt.js) ──► chat() ──► tool arguments ──► toClaims (validate) ──► Claim[] ──► deterministic engine
                                          │
                     @forge/llm in Forge  │  fake in tests
```

- `app/src/llm/tool.js`: the `record_statements` tool. Its JSON schema mirrors the [Claim schema](claim-schema.md), with enums for kind, unit, metric, statistic and scope. It has no fields for ids, issue keys, verdicts, evidence or provenance.
- `app/src/llm/prompt.js`: system prompt `extract-v1`. The issue is fenced by random markers and described as untrusted data.
- `app/src/llm/extractor.js`:
  - `callModel` does one call per issue, with the tool forced and no sampling parameters.
  - `toClaims` validates the output.
  - `recordRun` / `replayExtractor` save a run and replay it into `auditIssues`.
  - `runCost` totals tokens, cost and latency.
- The same code runs in Forge and in evaluation. Only `chat` differs: `chat` from `@forge/llm` in Forge, a fake in tests. Recorded runs are replayed locally with `npm run evaluate -- --runs <dir>`, so scoring is free and repeatable.

## Guards

| Risk | Guard |
|---|---|
| Invented or paraphrased text | `quote` must appear in the named field, whitespace aside. |
| Wrong numbers | `number_text` must be in the quote, and `value` must equal its parsed value (`50k` → 50000). Units come from an enum. |
| Wrong issue | We set `id`, `issueKey`, `refs` and `extractor`. The model cannot. |
| Verdicts from the model | No schema field for them. Any extra field rejects the statement. Verdicts, provenance and evidence comparisons stay in the deterministic engine. |
| Prompt injection in tickets | Random fences, an "untrusted data" instruction, one forced tool, no actions, exact-quote validation. Semantic relabeling (e.g. a claim turned into a "passed measurement") is flagged by cross-checks against the rules. |
| Model and rules disagree | Polarity, kind, unit and bound differences are counted as warnings in every run. |
| Call fails | That issue falls back to the rule extractor. Each claim's `extractor` says which method produced it. |

## Prompt versions

- **extract-v1:** every quantity had to carry a `min` or `max` bound, so exact readings like "measured at 240 ms" came back as "at most 240 ms". The one v1 smoke test is kept in `data/eval/runs/smoke-202612182219/`, but `compare-runs` leaves it out of v2 results.
- **extract-v2:** `bound` is `null` unless the sentence states a limit ("under", "at least", "more than", "up to"). An unbounded quantity can't be strict. A claim with no stated bound ("handles 2,000 rps") is still compared in its implied direction: at least for capacity, at most for latency. The rule extractor is unchanged, and so is its baseline.

## Evaluation notes (post-hoc development analysis)

Results so far come from the development and sample scenarios. These were inspected during development, so they're not held-out performance. The held-out set hasn't been created.

- `data/eval/results/v2-r1-original.md`: the first Sonnet and Haiku runs, as originally scored.
- `data/eval/results/v2-r1-adjusted.md`: the same records re-scored after two changes made once we'd seen those results.
  1. Model statements now go through the disclaimer-line rule the rule extractor already uses: a quote is skipped only if it lies entirely on a line starting "Synthetic sample". Limitations and negative evidence on ordinary lines are kept.
  2. `direction` (the comparison the engine actually makes) is reported next to `operator` (the bound exactly as extracted). `operator` keeps its original definition.

### Hybrid post-processing (`app/src/llm/hybrid.js`, opt-in via `--hybrid`)

Sonnet's statements stay primary. Deterministic rules only normalize or check each statement against its own quote; rule-only statements are never added.

1. **Numbers** are re-read from the quote: percentages, `8k`, ranges and explicit comparison words. A model number is kept only if it appears in the quote, parses to the model's value, and its unit is named in that quote. That covers written numbers and "312 duplicate records".
2. **Context:** the quote is kept, and the containing sentence is stored as `context`. Only a heading fragment ("Capacity: verified.", "Done.") merges, into the statement right after it, and only if both have the same kind and polarity.
3. **Self-reported outcomes:** a measurement that only reports success, with no observation wording and no numbers, in an issue whose type and summary don't make it a report, is treated as a claim (`evidenceQuality: 'self-reported'`). Other measurements keep their kind and are marked `observed`, `reported` or `ambiguous`. Self-reported failures stay negative evidence.
4. **Commentary gate:** drops text like "This is an extrapolation." or one-word lines. Claims with no numbers, such as qualitative, categorical, negative and security claims, are kept.

Results: `data/eval/results/v2-r1-hybrid.md`. The Dedup evidence-matching change is held back on purpose.

## Known limitations (frozen at `freeze-sonnet-hybrid-v1`)

- **Grouping recall.** Similarity thresholds (0.45 strong, 0.2 weak) were tuned on the rule extractor. With the richer Sonnet output, IDF weights shift, so some true paraphrases score just under 0.2 and stay ungrouped (62% end-to-end recall on development data). Not tuned further, to avoid fitting the development set.
- **Linked failures with different wording.** A linked bug ("312 duplicate records… after EVAL-12") isn't treated as evidence against a claim ("dedup job completes without errors") when they share no subject words, so the claim shows as unsupported instead of contradicted. A planned change would let explicit links and key references establish relevance, but never contradiction on their own.
- **Engine display text (frozen).** The engine's evidence step quotes the first measurement and first limitation in an evidence issue, not the one that decided the verdict. Its independence note ignores disputing issues ("Single source…" on a disputed claim). Verdicts are unaffected. The UI's display model (`app/src/view/model.js`) works around both: it shows the deciding measurement only when the engine names it or exactly one sentence fits, and otherwise says it can't be identified. To fix in the engine after the held-out evaluation.
- **Units.** Only users, ms, percent, records, checks and rps are understood. Numbers in other units (rows, minutes, GB) are ignored.

## Paid-call safeguards (development only)

Forge has no hard dollar cap. It only has usage emails at 50/75/90/100%, and an hourly Forge LLM quota of $1 per hour per app for apps that aren't paid. That quota limits the rate, not the total. So Echo enforces its own ceiling, and **the $5 maximum is not guaranteed by the platform**.

- **One path.** Only `resolvers/index.js` imports the paid model, and it only passes it to `runEvalCall` (`app/src/eval/runner.js`). A test enforces this.
- **Gates, all server-side and failing closed:**
  1. The kill switch is off.
  2. `ECHO_LLM_EVAL=on` (development variables only).
  3. Your account matches `ECHO_LLM_EVAL_ACCOUNT`.
  4. The installation matches `ECHO_LLM_EVAL_INSTALL`.
  5. The environment is not production.
  6. The model is Sonnet 5.5 or Haiku 5.5.
  7. The issue is a bundled synthetic one.
  8. It's the first attempt for that issue in this run.
- **Global ceiling: $2** (`app/src/eval/budget.js`, a code constant).
  - The ledger is an append-only log in Forge storage. Each reservation atomically claims the next entry (`FAIL_IF_EXISTS`), so concurrent requests can't both use the same headroom.
  - Forge storage is per installation, so pinning paid calls to one installation is what makes this ledger global.
  - No TTL and no deletes, so deploys, restarts and billing months don't reset it.
  - A missing ledger refuses calls. It's created once, starting from `ECHO_LLM_PRIOR_SPEND_USD`, and can't be recreated lower.
- **Worst-case reservation, before each call:**
  - Input tokens are bounded by the request's size in bytes plus 1,000, and output by 2,000 tokens.
  - Requests over 60 KB are refused, and so are models with unknown prices.
  - Refunds happen only when usage is complete and within the bound.
  - A thrown call has unknown billing. It keeps the full reservation and is never retried.
  - Missing or out-of-bound usage keeps the reservation and latches the kill switch.
- **Kill switch:** the "Switch off paid calls" button (a storage latch, effective immediately), or `ECHO_LLM_KILL=on` (takes effect on deploy).
- **Fallback:** every refusal returns `fallback: 'rules'`. Replay uses the rules for any issue without a model result. Live audits use only the rules.
- **Limits:** 20 calls per minute, 400 calls in total.
- **Uninstalling deletes Forge storage.** After a reinstall, set `ECHO_LLM_PRIOR_SPEND_USD` to the billed amount before recreating the ledger.
- **Records:** `node scripts/fetch-eval-runs.mjs 2h` rebuilds them from the logs. `scripts/compare-runs.mjs` reports mean (min–max) per model next to the rule baseline.

## Setup you need to do (only if we go ahead with paid calls)

1. Billing details in the Developer Console. Forge LLMs has no free quota.
2. Variables:
   ```bash
   forge variables set -e development ECHO_LLM_EVAL on
   forge variables set -e development ECHO_LLM_EVAL_ACCOUNT <your-account-id>
   forge variables set -e development ECHO_LLM_EVAL_INSTALL <installation id shown in the dev tab>
   forge variables set -e development ECHO_LLM_PRIOR_SPEND_USD 0
   ```
3. Redeploy, click **Create ledger**, then **Smoke test**.

## Proposed model and cost

Measured prompt size: about 1,300 input tokens per issue, mostly the tool schema, which is sent on every call. Output is about 200 tokens.

| Model | One pass over the 27 dev issues | 500-issue project (later) |
|---|---|---|
| `claude-haiku-5-5` | ~$0.03 | ~$0.56 |
| **`claude-sonnet-5-5`** (proposed) | **~$0.12** | ~$2.24 |
| `claude-opus-5-5` | ~$0.24 | ~$4.48 |

Proposal: **Sonnet 5.5** as the main candidate, with Haiku 5.5 as the cheap comparison. Run each about 3 times to check stability. Expected total spend is about $0.50. **Proposed hard cap: $5.** I would stop and report before going past $2.

## Open questions and blockers

- Not documented: a JSON or strict-schema mode (we rely on tool calling plus our validator), per-model tool-calling support, error codes for rate limits and moderation, and whether `forge tunnel` can call Forge LLMs. The first real call answers most of these.
- A per-project spend cap isn't confirmed in the docs.
- Per-issue extraction can't make subject names consistent across issues ("ingest service" vs "ingestion tier"). If `about.subject` helps but names drift, the next step is a small deterministic subject-alias pass, or one call per small batch of issues.
- Full-project async processing isn't started, as requested.
