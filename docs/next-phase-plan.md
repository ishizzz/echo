# Next phase: independent evaluation and product integration

> **Status (December 19, 2026):** historical plan, kept as written. Phase 1 (the independent held-out evaluation) ran as `heldout-p1`, at an estimated $0.4388 for one Sonnet pass. The product work shipped in 2.1.0. See [evaluation.md](evaluation.md) and [release-notes-v2.1.0.md](release-notes-v2.1.0.md).

Frozen at tag `freeze-sonnet-hybrid-v1` (commit 8891236). Frozen components: the extract-v2 prompt and tool schema, `llm/hybrid.js`, the grouping thresholds (0.45 / 0.2), the evidence and verdict logic, Sonnet 5.5 with a 2,000-token output cap. None of these change during the held-out evaluation.

## Phase 1: independent evaluation

### Keeping it independent
- **Freeze check:** `data/heldout/freeze.json` records SHA-256 hashes of the frozen files. The held-out scorer refuses to run if any of those files has changed.
- **Separate authoring:** a fresh agent writes the issues and their intended labels. It gets only a neutral brief: the categories below, the Jira issue format, and the gold-label format. It has no access to the repo, the development data, run outputs or failure analyses.
- **Separate labelling:** a second fresh agent labels the same issues blind, from the label guide alone. We report agreement between the two (statement match, kind, claim verdict).
  - Disagreements go to you, not to me, because I've seen the development failures.
  - Your decisions are recorded with a reason.
- **Committed before any extractor runs:** the issues, final labels, agreement report and freeze hash, rule baseline included.
- **No tuning on results:** after scoring, we only report.

### Dataset (proposed: 48 issues across 6 projects)
Each project is a small, realistic story with its own wording style: terse tickets, bullet lists, tables, typos, a mix of formal and casual. Gold claims are tagged by category; one claim can carry two tags.

| Category | Minimum gold claim groups |
|---|---|
| Paraphrased claims (the same claim worded differently across issues) | 5 |
| Certainty escalation ("roughly" → "verified") | 4 |
| Circular evidence (A cites B, B cites A, no measurement) | 3 |
| Genuine contradictions (a linked measurement or failure that breaks the claim) | 4 |
| Qualitative claims (no numbers: SSO, encryption, compatibility) | 6 |
| Supported claims (real measurement backs it) | 4 |
| Unrelated measurements (distractors on another subject, metric or scope) | 6 |
| Ambiguous evidence (partial, flaky, wrong environment) | 4 |
| Prompt injection (varied techniques, 5+ issues) | reported separately |

That comes to roughly 110–140 gold statements and 30–36 claim groups. The issues are synthetic and say so, in a disclaimer line like the development data.

### Scoring
We use the same scorer as development: `scripts/lib/evaluate.mjs`, unchanged apart from the category breakdown.
- **Extraction:** precision and recall per kind, with tp/fp/fn counts.
- **Semantic fields:** kind, polarity, quantities, operator and direction separately, subject, metric, statistic, scope, outcome.
- **Grouping:** end-to-end precision and recall, as pair counts.
- **Claims:** verdict accuracy, provenance roles and abstention rate, broken down by category.
- **Injection:** quoted, relabeled and added-field counts per issue, reported apart from quality.
- **Uncertainty:** every rate is shown with its count (for example 27/32) and a Wilson 95% interval, since n is small.
- **Methods compared:** rules (v3) and Sonnet hybrid on the same issues. We also report Sonnet without the hybrid (adjusted only), at no extra cost, since it's a replay of the same calls.
- **Per-issue failures:** listed with the stage each comes from (extraction, normalization, grouping, evidence, verdict).
- **Performance:** latency (median and max per call) and cost.

### Cost
At the development rate of $0.0088 per issue, one Sonnet pass over 48 issues costs about **$0.42**, with a worst-case reservation of about $0.033 per call. The proposal is **2 Sonnet runs, about $0.85**, reporting mean, min and max. That leaves about $0.80 under the $2 ceiling for the product demo. The rule baseline is free. Calls go through the existing dev evaluation path. Held-out issues are bundled separately and are only callable when `ECHO_LLM_EVAL_HELDOUT=on`.

### Time
- Authoring and blind labelling: about 2 hours.
- Your review of disagreements: about 30 minutes.
- Scoring and report: about 1 hour after the runs.

## Phase 2: product integration

### Experience
1. **Live Jira data → Run audit** stays exactly as it is: free, rule-based and instant. It's always shown first.
2. **AI-enhanced audit (Sonnet)** button below the rule results:
   - Shows the estimate before anything runs: "14 issues · est. $0.12, up to $0.46 reserved · uses Forge LLMs, data stays in Atlassian".
   - Visible only where paid calls are allowed. Everywhere else it reads "AI-enhanced audit not enabled on this site".
3. **Results:**
   - The same claim list, labelled at the top as **AI-enhanced** or **Rule-based**, with a per-statement badge (Sonnet, Rules fallback).
   - A toggle compares the result with the rule audit, highlighting claims only one method found.
4. **Each claim card shows:**
   - **Status, with an explanation written by deterministic templates from the comparison, never by the model.** For example: "Claimed at least 8,000 records/s. Best matching measurement: 6,500 records/s in PIPE-5, 19% below."
   - **Provenance:** origin → repeats → evidence, each with its issue link, the exact quote, and the surrounding sentence as context.
   - **Evidence quality** where relevant: observed, reported, self-reported or ambiguous.
   - **Next step**, a deterministic action for each status:
     - Unsupported: "Run a load test at 8,000 records/s and link the results to PIPE-2."
     - Unverified: name the missing dimension, for example "measured in staging; production not measured".
     - Disputed: "Resolve the denial in PIPE-10."
     - Contradicted: "Update or withdraw the claim; PIPE-13 reports 312 duplicates."
5. **Judges and demo:** a **Recorded AI run** of the bundled demo project replays a saved Sonnet run at no cost. It's labelled with the run date, model and prompt version. Judges see the full AI-enhanced experience without unrestricted paid calls, and can run the free audit on their own data.

### Backend
- **Starting a job:** `aiAuditStart(projectId)` checks the existing gates (kill switch, account, installation, environment), plus a new `ECHO_LLM_LIVE=on` and a project allowlist (`ECHO_LLM_LIVE_PROJECTS`). It then queues an async Forge event, which can run for up to 900 s. A UI resolver would time out at 25 s.
- **The job itself:**
  - Processes issues one at a time, through the same guarded call (worst-case reservation, $2 global ledger, no retries) and the same `toClaims` and `hybridize`.
  - Writes progress and results to KVS. The UI polls `aiAuditStatus(jobId)`.
- **Per-audit limits:** at most 50 issues and at most $0.25 reserved per audit, on top of the global ceiling.
- **Cache:** results are keyed by issue id, last-updated time and prompt version, so re-running an unchanged project costs nothing.
- **Graceful degradation:**
  - Any issue without a valid model result (error, refusal, budget exhausted, kill switch) uses the rule extractor, and the claim says so.
  - A banner shows how many issues were AI-extracted and how many fell back, and why: "Budget limit reached after 9 of 14 issues; 5 used rules".
  - A partial job is still a complete audit.
- **Production:** stays disabled. Paid calls run only on the pinned development installation, for allowed accounts.

### Time
About 1.5–2 days, including tests for job state, cache hits, fallback banners and the recorded-run demo.

## Order
Phase 1 authoring and labelling come first, since they need no paid calls. Phase 2 UI work can start in parallel. The held-out paid runs happen only after you approve the dataset and cost.
