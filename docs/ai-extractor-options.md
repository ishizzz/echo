# AI-assisted extraction: options

> **Status (December 19, 2026):** decision record, kept as written. Option A (Forge LLMs) was chosen; it is used only on the developer's development installation. See [architecture.md](architecture.md).

Goal: an LLM fills in the [Claim schema](claim-schema.md), quoting its source exactly. It never assigns verdicts. Grouping, provenance and verdicts stay deterministic.

Checked against Atlassian docs on 2026-12-13. The Codegeist rules page refused automated access, so the hackathon points come from secondary sources and must be confirmed on the official rules.

| | A. Forge LLMs (Atlassian-hosted) | B. External LLM API | C. Offline, evaluation only |
|---|---|---|---|
| **What** | `@forge/llm` `chat()` from a resolver or async consumer. Claude models on Bedrock inside Atlassian. | Call a provider's API from Forge via `permissions.external.fetch.backend`. | A local script runs a model over `data/eval` and scores it with `npm run evaluate`. Not in the app. |
| **Status** | GA since July 2026. | n/a | n/a |
| **Complexity** | Low–medium. Add an `llm` module and a prompt. Tool calling works, but no JSON mode is documented, so use a tool schema plus our validator. | Medium. Egress config, secret storage for the key, retries. | Low. The extractor interface already exists. |
| **Permissions** | No scope needed. Adding the `llm` module is a major version, so admins must re-approve. Admins see LLM use in the listing and at install. | New egress domain, so admins must re-approve. Customers can block egress. | None. |
| **Privacy** | Data stays in Atlassian. Moderated like Atlassian's own AI. Keeps Runs on Atlassian eligibility. Training use and residency aren't stated in the pages read. | Jira data leaves Atlassian. Loses Runs on Atlassian ("must not egress data"). Needs the provider's data terms. | Synthetic data only. Sends nothing from Jira. |
| **Cost** | Paid by the app developer, with no free quota and no Codegeist credits. Haiku 5.5 costs about $0.50 per 1M input tokens and $2.50 per 1M output. A 500-issue project is about 0.3M tokens, so cents. | Provider rates and our own key. | A few cents per run. |
| **Latency** | Limits: 100 requests/min and 500k tokens/min per installation. Resolvers stop at 55 s, so a full project needs async events (up to 900 s) and progress polling. | Same Forge timeouts, plus network. | Doesn't matter. |
| **Deployment** | Manifest `llm` module, then a major version deploy and admin approval. | Egress permission, secret, then a major version deploy and admin approval. | None. |
| **Hackathon** | Native Atlassian tech, allowed and optional. Billed to us. Strongest story ("data never leaves Atlassian"). | Hurts the trust story. Needs approval to send Jira data out. | Not demo-able alone, but it's what proves A works. |

## Recommendation

**Do C first, then A. Don't do B.**

1. **C, this week.** Write an `llmExtractor(issue) -> Claim[]` that uses the same prompt and tool schema planned for Forge. Run it offline on `data/eval` and on a **new, unseen test scenario**, and compare it with the rule baseline (`data/eval/baseline-rules-v2.json`). Keep it only if extraction recall and end-to-end grouping clearly improve, with no invalid quotes. This needs approval for the model account and spend. Only synthetic data is sent.
2. **A, if C passes.** Run the same extractor through `@forge/llm` in an async consumer, caching results per issue by `updated` time. Rules stay the fallback and the default. The UI shows which extractor produced each statement (`claim.extractor`).
3. **Guardrails, both stages.** Model output goes through `validateClaim(claim, issue)`, which rejects any non-exact quote. The model never sees or sets statuses. Analysis stays deterministic, so the same claims always give the same verdicts.
