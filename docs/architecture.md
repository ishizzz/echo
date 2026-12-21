# Architecture

Echo is one Forge app: a Jira global page built with UI Kit, a resolver function and a background queue consumer. Its functions, storage and model calls are hosted by Atlassian. The manifest declares no external egress, so Echo's code has no permitted route to send data to non-Atlassian servers.

**The principle: AI interprets language; deterministic code assesses evidence.** A model may turn issue text into structured statements, and that is all it may do. Grouping, provenance, evidence qualification and every verdict are deterministic, tested code shared by all three execution paths.

## Manifest

| Module | Key | Purpose |
|---|---|---|
| `jira:globalPage` | `echo-hello-world-global-page` (template key, kept so installs aren't disrupted) | The Echo page, `src/frontend/index.jsx` |
| `function` | `resolver` | All UI calls (`src/resolvers/index.js`) |
| `consumer` and `function` | `echo-ai-audit`, `ai-audit-worker` | One issue of a live AI job per event (`src/ai/consumer.js`, 300 s timeout) |
| `llm` | `echo-llm` | Claude through Forge LLMs |

Permissions: `read:jira-work` and `storage:app` only. No external domains.

## Three execution paths, one engine

```mermaid
flowchart TB
  subgraph A["1. Live audit: every installation, no model"]
    A1["UI: Run audit / Re-audit"] --> A2["resolver auditProject"]
    A2 --> A3["jira/client.js<br/>asUser, up to 500 issues"]
    A3 --> A4["jira/normalize.js<br/>ADF to plain text"]
    A4 --> A5["Rule extractor<br/>engine/claim.js"]
  end
  subgraph B["2. Explore demo: every installation, no model"]
    B1["Bundled fictional scenarios<br/>eval/scenarios.js"] --> B2["Saved Sonnet output<br/>data/recordedRun.js"]
    B2 --> B3["Hash check per issue,<br/>replay saved statements,<br/>hybrid checks"]
  end
  subgraph C["3. Live AI: developer's development installation only, off"]
    C1["resolver aiAuditStart"] --> C2["liveGate + kill switch<br/>plan within $0.25"]
    C2 --> C3["Forge queue<br/>one event per issue"]
    C3 --> C4["worker: liveGate again,<br/>paidCall"]
    C4 --> C5["Forge LLM: Claude"]
    C5 --> C6["Validate, hybrid checks,<br/>cache per issue snapshot"]
  end
  A5 --> E
  B3 --> E
  C6 --> E
  E["engine-v2: group, provenance,<br/>retrieve, qualify, verdict + basis"] --> F["ai/relations.js<br/>link, mention or inferred"]
  F --> G["view/model.js<br/>order, wording, next step, draft task"]
  G --> H["AuditScreen.jsx<br/>UI Kit workspace"]
```

The recorded demo never calls a model. It replays statements saved from a Sonnet run on 2026-12-18 (prompt extract-v2), applies the same hybrid checks as the live path, and recomputes the verdicts with the current engine. An issue whose text no longer matches its saved hash is read by the rule extractor instead, and the coverage line says so.

## The evidence engine (`app/src/engine-v2/`)

| Step | File | What it does |
|---|---|---|
| Extract | `extract.js` (with v1 `engine/claim.js`) | Statements of four kinds: assertion, measurement, target, limitation. Rule-based, or replayed or AI statements. Each measurement is attributed to a system (`attribution.js`): its own subject first, then a single test description in the issue, then the issue summary. Anything ambiguous can't support a claim. |
| Group | v1 `engine/match.js` | Groups restatements of the same claim by IDF-weighted similarity (frozen thresholds 0.45 and 0.2), with boosts for Jira links and matching numbers |
| Provenance | v1 `engine/provenance.js` | Orders the group by creation date and marks the earliest grouped claim, restatements and stronger restatements by certainty wording |
| Retrieve | `retrieve.js` | Finds candidate evidence anywhere in the project, not only in linked issues |
| Qualify | `qualify.js` | Accepts or rejects each candidate: same system, unit, metric, statistic, scope and denominator; explicit exclusions ("was not part of this test") win. Every rejection keeps a reason. |
| Verdict | `evidence.js`, `index.js` | Contradicted, Disputed, Unsupported, Not verified or Supported, plus `basis`, the exact statement that decides it |

The v1 engine (`app/src/engine/`) and the LLM code (`app/src/llm/`) are frozen at tag `freeze-sonnet-hybrid-v1`, and `data/heldout/freeze.json` holds their hashes. v2 reuses v1's extraction, grouping and provenance unchanged.

**Provenance is an ordering, not proof of copying.** A Jira link or an issue reference is shown as explicit. Grouping by similar wording only shows that statements say the same thing and which came first.

## Display layer

`src/view/model.js` turns an audit into what the UI shows. It never changes a verdict:

- findings in priority order: contradicted, disputed, confident but unproven, then the rest
- reasons reworded for people, with the raw reason kept alongside
- a specific next step and a copyable validation task

`src/frontend/IssueKey.jsx` opens real issues through `router.getUrl` from `@forge/bridge`. Demo keys are marked as samples and aren't links.

## Paid-call safeguards (live AI path)

Every model call goes through `paidCall` in `src/eval/paid.js`:

1. **Gate** (`src/eval/runner.js`, `gate`): all of these must hold:
   - `ECHO_LLM_EVAL=on`
   - the viewer is the pinned account
   - the installation is the pinned one
   - the environment type is exactly `DEVELOPMENT`, read from the Forge runtime (`src/eval/environment.js`)
2. **Live gate** (`src/ai/audit.js`, `liveGate`): `ECHO_LLM_LIVE=on`, and the project ID is in `ECHO_LLM_LIVE_PROJECTS`.
3. **Kill switch:** `ECHO_LLM_KILL=on`, or a stored flag. It's checked when a job starts, for each issue, and again after reserving.
4. **Ledger** (`src/eval/budget.js`): an application-enforced, estimated spending ceiling of `CEILING_USD = 2.0`, a code constant. It isn't a platform billing cap. The estimated worst-case cost is reserved atomically before each call, with limits of 400 calls in total and 20 a minute (`src/eval/limits.js`).
5. **Attempt deduplication:** each issue's attempt key can be claimed only once, so Echo itself never makes a second call for a duplicate event. This is application-level deduplication; it doesn't guarantee anything about how the platform bills. Echo never retries calls.
6. **Settle:** the unused reservation is refunded only when the reported usage is complete and within the bound. Otherwise the worst case stays charged and paid calls switch off.

The ledger lives in Forge storage, which is separate for each installation, so it applies to the one pinned installation. Because no other installation can pass the gate, that is the only place spending can happen. It would not cap spending across several installations.

Production has no Echo variables, so it cannot satisfy the conditions a paid call requires. `app/test/fail-closed.test.mjs` covers this case, a forged job event, development variables copied into production, a missing ledger, and a missing or unknown environment type.

## Storage

- **Production:** Echo writes nothing. All writes to app storage are behind the development-only gate.
- **Development installation:** live AI job state, issue snapshots for jobs, cached model output, the spending ledger and evaluation records.

See [privacy-policy.md](privacy-policy.md).

## Developer-only code

The Developer tab appears only for the pinned account, and its resolvers check the account again on the server. `Developer.jsx`, `DevEvaluation.jsx`, `MockAudit.jsx`, `AuditView.jsx`, `nextStep.js` and `data/mockAudit.js` are evaluation tools or early prototypes that judges never see.

## Tests

`npm test` runs 25 script tests (importer and scoring) and 152 app tests (engines, display model, LLM validation, hybrid checks, live AI job, safeguards). It uses no network and calls no model.

## Related

- [claim-schema.md](claim-schema.md): the Claim contract between extraction and analysis
- [llm-extraction.md](llm-extraction.md): extractor design
- [evaluation.md](evaluation.md)
- [known-limitations.md](known-limitations.md)
