# LLM extraction with Forge LLMs

Status: the code and tests are in place. **No model has been called, and the manifest is unchanged.** The next step needs your approval (see Setup).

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

## Setup you need to do (after approving)

1. **Billing.** Forge LLMs has no free quota, and usage is billed to the app developer on the Forge monthly bill. Add billing details in the Developer Console if you haven't. The cost dashboard is under Usage and costs. Atlassian describes usage alerts at 50/75/90/100% of a budget; check whether you can set a budget there, since I couldn't confirm it from the docs.
2. **Approve the manifest change.** Adding `modules.llm: [{ key: echo-llm, model: [claude] }]` is a **major version**. Your development installation must accept the upgrade (`forge install --upgrade`, as with the scope change before). Admins see that the app uses Forge LLMs.
3. **Approve the spend cap** below.

What I would then do: add the `llm` module and `@forge/llm` 1.1.1, plus a **development-only** resolver. It accepts at most 20 bundled synthetic issues, refuses outside the development environment, and returns a run record. A hidden dev tab runs one scenario at a time and shows the record to save under `data/eval/runs/`. No Jira data is sent; only the bundled synthetic scenarios are.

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
