# Echo

**Repetition is not verification.**

An engineering team estimates that its application can support 50,000 concurrent users. The estimate appears in an infrastructure ticket, makes its way into customer documentation, and eventually becomes a verified item on the release checklist.

But the application has only been tested with 30,000 users.

Somewhere along the way, an assumption became a fact.

We call this **assumption laundering**.

Echo is an evidence-aware release assurance tool built natively on Atlassian Forge. It traces claims across Jira issues, identifies growing certainty without corresponding evidence, and helps engineering teams investigate and resolve unsupported assertions before release.

Your Jira board tells you what's done. Echo helps you understand what the evidence actually supports.

> Echo judges individual claims, not whether a release is safe to ship. It finds claims with recognizable wording and does not promise to find every claim in a project.

**Demo video:** [https://youtu.be/sLNjlz75iYc](https://youtu.be/sLNjlz75iYc)

![Echo's live rule-based audit of a 30-issue project. The claim "Capacity: verified. Platform scales to 50,000 concurrent users" is Not verified: claimed at least 50,000 users, measured 30,000 in MER-5, with a next step to run a 50,000-user test and re-audit.](docs/images/audit-workspace.png)

*Live rule-based audit of the 30-issue Larkspur dataset, imported as Project Meridian (MER).*

## Built for software teams that need evidence, not just checkmarks

Release managers, engineering leads and QA teams make decisions using information scattered across Jira. A completed ticket can tell them that work was done, but not necessarily that a technical assertion has been validated.

Echo helps teams:

- Catch unsupported technical assurances before release reviews.
- Find relevant test evidence without manually searching through dozens of tickets.
- Distinguish missing evidence from actual contradictory results.
- Turn uncertainty into concrete validation tasks.

Rather than introducing another approval process, Echo brings evidence review into the Jira workflow teams already use.

## Try it (judges)

1. **Install:** [Install Echo in your Jira site](https://developer.atlassian.com/console/install/1946ccee-21b0-4381-8546-7a10e08c5006?signature=AYABeK0Db0YIt3vY7X4r761Pg%2FsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBaynK8xQil3gC6xKAJ0IlUQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJDUxh2jPCBahLrysAIBEIA7TU%2BdFeGy%2By3jOYHMBSGh3qQuNcecatXlK5INHAD2iSWxl%2BKb4O2k2M6w0YkwDF0ar12AUK8OoStpDYAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFMToyRz%2BqQVOpXGuhF3IKEAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDgtqtpGSeSgYcOZOAgEQgDvxxwkvz0e9zdr5qrA1wdeAwlYiyGRcEyQlbd18kVDWCYZmX2TE6R5%2BcRkjp2mUhRBwzazq4jw%2FV%2FTpFgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAT037AVS8E2XVvhK2jakXxsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy94uCIS%2FZB%2FZ4impcCARCAO%2BvrNCttVW%2F9u%2BJrSuOmtAIeHSuYjFx8Nf6wxluHGtXbbP8df6p4FzNXH5amPRHCSiwVEo9WBltFS0pyAgAAAAAMAAAQAAAAAAAAAAAAAAAAABLFxYmmQfLY7kFZuB8yxRH%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIZIiYh4AhoEtjIEP4zouA3R7AIm3UDriq4xd2Sci%2Bm5EtICgRuZIGr2K0WiQ6AT1ZxBRNy1Lnz0ILYaeud26prcTg%3D&product=jira). Echo asks for two permissions: read Jira work and app storage.
2. Open **Apps → Echo** in Jira.
3. Select **Explore the demo** for a recorded AI audit of a fictional release. No setup is needed, and no model is called.
4. Open **Live audit**, choose a project and select **Run audit** for a rule-based audit of your own issues.

Full walkthrough, including the Larkspur demo project: [docs/judge-quick-start.md](docs/judge-quick-start.md).

## How it works: Audit → Investigate → Act → Re-audit

The live walkthrough uses Project Meridian (MER), a Jira project loaded with the fictional Larkspur Release 2.4 dataset. It starts with 30 issues, and adding the validation result MER-31 in step 4 makes 31 ([docs/demo-workspace.md](docs/demo-workspace.md)).

1. **Audit.** Echo reads the project and finds claims such as "Platform scales to 50,000 concurrent users". In the dataset, it begins as a rough capacity estimate in MER-2, which Echo detects as a separate claim. Echo groups the restatements in the cluster story (MER-3), the enterprise scaling FAQ (MER-23) and the go/no-go checklist (MER-30), where the claim has become "Capacity: verified."
2. **Investigate.** The finding is **Not verified**: MER-5's load test reached only 30,000 users. In the recorded demo below, the claim's history, in creation order, shows its wording growing more certain: a low-certainty capacity estimate, a medium-certainty infrastructure story, then high certainty in the customer FAQ and the release checklist. The deciding evidence is a load test that reached 30,000 users, quoted exactly with its stated limit. Latency and error-rate figures from the same test are listed as considered but not counted, because they give no comparable number. Stronger wording is never treated as evidence, and creation order shows how the claim spread, not who copied whom. In the Larkspur dataset's documented acceptance test, a marketing-site test at 80,000 users (LARK-6) was also rejected, because its report says the application was not part of the test.

   ![Recorded AI demo: the 50,000-user claim spreads from EVAL-2 (earliest grouped claim, low certainty) to EVAL-3 (stronger, medium), EVAL-4 (stronger, high) and EVAL-6 (restates, high). EVAL-5's 30,000-user load test decides the verdict; its latency and error-rate figures are considered but not counted.](docs/images/claim-propagation.png)

   *Recorded AI extraction: claims extracted by Claude Sonnet on 2026-12-18 and replayed, with verdicts recomputed by the engine and no model call. Sample keys don't open in Jira.*
3. **Act.** Echo states the next step ("Run a test that reaches at least 50,000 users… and link it to MER-30"), offers **Open MER-30**, and drafts a validation task to copy into Jira. Echo never creates or edits issues itself.
4. **Re-audit.** MER-5's 30,000-user load test counted as evidence but couldn't verify a claim of at least 50,000 users: insufficient evidence, not a contradiction. After MER-31, a validation test reaching 55,000 users, is added, a re-audit finds it and the claim becomes **Supported**, because the new measurement meets the claimed threshold. MER-5 is kept as earlier evidence. Supported covers this claim only, not release readiness.

   ![The claim panel for "Capacity: verified. Platform scales to 50,000 concurrent users.", before (top) and after (bottom). Before, MER-5: Not verified, measured 30,000 users, with a next step to run a 50,000-user test. After, MER-31: Supported, measured 55,000 users, meeting the claimed threshold.](docs/images/reaudit-before-after.png)

   *The same 50,000-user capacity claim, audited before and after MER-31 was added. MER-5 provided insufficient evidence at 30,000 users; MER-31 meets the claimed threshold at 55,000 users.*

## What runs where

| | Available to | Model calls | What it shows |
|---|---|---|---|
| **Live audit (rule-based)** | Every installation | None | Your own Jira issues, read as you, audited by deterministic rules. Nothing is stored. |
| **Explore demo (recorded AI)** | Every installation | None | A saved Claude Sonnet extraction of fictional issues, replayed. Verdicts are recomputed live by the same engine. |
| **Live AI-enhanced audit** | The developer's own development installation only | Claude via Forge LLMs | AI extraction on allowlisted synthetic test projects, with a spending ledger and kill switch. Currently switched off. |

## Architecture

```mermaid
flowchart LR
  subgraph prod["Every installation"]
    J[("Jira issues<br/>read as the user")] --> C["jira/client.js<br/>normalize.js"]
    C --> R1["Rule extractor"]
    B[("Bundled fictional scenarios<br/>+ saved Sonnet output")] --> H["Hash check, then replay<br/>no model call"]
  end
  subgraph dev["Developer's development installation only (off)"]
    G["liveGate: account, installation,<br/>environment, allowlist"] --> Q["Forge queue<br/>one issue per event"]
    Q --> P["paidCall: ledger, kill switch,<br/>no retries"]
    P --> L["Forge LLM (Claude)"]
    L --> K[("Cached per issue")]
  end
  R1 --> E
  H --> E
  K --> E
  subgraph engine["Shared deterministic evidence engine (engine v2)"]
    E["Group claims, trace provenance,<br/>retrieve and qualify evidence, verdict"]
  end
  E --> V["view/model.js<br/>display only"] --> U["UI Kit audit workspace"]
```

**The principle: AI interprets language; deterministic code assesses evidence.** A model may only turn issue text into structured statements. Grouping, provenance, evidence qualification and every verdict come from deterministic code that is tested, versioned and the same in all three paths.

Details, module map and data flow: [docs/architecture.md](docs/architecture.md).

## Why Forge

Forge is part of how Echo keeps its promises, not just where it is hosted.

- **Reads as you.** Jira requests use `asUser()`, so Echo sees exactly what the viewer can see and nothing more.
- **Two permissions, no external egress.** `read:jira-work` and `storage:app`. The manifest declares no external egress, so Echo's code has no permitted route to send data to non-Atlassian servers.
- **Atlassian-hosted AI.** Forge LLMs runs Claude on Atlassian-hosted infrastructure, so the AI path needs no external egress either.
- **Native workflow.** UI Kit renders the workspace inside Jira, keys open real issues, and the Forge queue runs long AI jobs in the background.
- **Safe by configuration.** Paid AI is unlocked only by development environment variables pinned to one account and one installation. A production installation has none, so it fails closed.

## Evaluation

Echo was evaluated on a **blind, synthetic held-out set**: 48 issues across 6 fictional projects, with 19 gold claims. One AI instance wrote the issues and intended labels without seeing the development data; a second, separate instance labelled them blind; and the project owner decided each disagreement. AI-written issues and labels may share biases with each other and with the extractor, so this is not real-world validation. The pipeline was frozen and hash-checked before scoring.

**Independent v1 results** (frozen `freeze-sonnet-hybrid-v1`):

| | Rules | Sonnet | Sonnet + hybrid checks |
|---|---|---|---|
| Extraction recall | 64% | 89% | 89% |
| Correct verdicts (of 19) | 7 | 10 | 9 |
| Injected lines quoted as statements | 3 | 0 | 0 |

**What we learned:** better extraction alone did not solve evidence reasoning. Sonnet raised extraction recall from 64% to 89%, but correct verdicts rose only from 7 to 10 of 19. Of the hybrid's 10 wrong verdicts, 5 involved extraction errors, 4 involved evidence never attached to its claim, and 2 came from gaps in the engine's relevance check and design. Some had more than one cause.

**Engine v2 (development results, not independent):** v2 was designed after studying those errors, so the held-out set is now exposed. On it, v2 gets 10 / 15 / 16 of 19 verdicts right, and false Supported verdicts fall from 2 / 3 / 2 to 0 / 1 / 1. On the original development set, results are unchanged.

Full method, tables and error analysis: [docs/evaluation.md](docs/evaluation.md).

## Safety and cost

- **Every Forge LLM call** goes through one guarded path. Before calling, it reserves the estimated worst-case cost against a $2.00 spending ceiling. The ceiling is enforced by Echo for the pinned development installation; it isn't a platform billing cap. The path never retries, and refunds only usage it can verify.
- **Fail-closed checks:** the development environment type comes from the Forge runtime, and the account and installation must match. A missing value blocks the call.
- **Total model spend:** $0.8473 of the $2.00 ceiling, as estimated by Echo's ledger. Atlassian's billing is the authority. This covers development, evaluation and a controlled live test ([docs/live-ai-test.md](docs/live-ai-test.md)).

## Limitations

- The rule extractor misses some claim wording and flags some ordinary sentences, such as instructions and disclaimers, as claims.
- Echo checks that a test measured the same system and quantity as the claim, not that the test environment matches production.
- Relationships inferred from similar wording show order of creation, not proof of who copied whom.

All known limitations: [docs/known-limitations.md](docs/known-limitations.md).

## Repository

| Path | Contents |
|---|---|
| `app/` | The Forge app: `manifest.yml`, `src/` and `test/` |
| `app/src/engine-v2/` | The evidence engine used in every path |
| `app/src/engine/` | v1 engine: rule extractor, grouping, provenance (frozen) |
| `app/src/llm/`, `app/src/ai/` | AI extraction, hybrid checks, recorded demo, live AI job |
| `app/src/eval/` | Paid-call gate, ledger, limits, evaluation runner |
| `data/` | Demo datasets, development and held-out evaluation data, results |
| `scripts/` | Evaluation, comparison, demo export and sample importer |
| `docs/` | Architecture, evaluation, limitations, privacy, test reports |

```bash
npm test          # 25 script tests and 152 app tests; no network, no model calls
npm run evaluate  # rules engine against the development scenarios
```

## Privacy and project status

- **Privacy:** production installations store no issue content and no personal data, and Echo declares no external egress. Atlassian's own platform processing is described in [docs/privacy-policy.md](docs/privacy-policy.md).
- **Dependencies:** advisories in transitive Forge SDK packages were reviewed by hand, not formally analysed; upgrades are deferred ([docs/dependency-audit.md](docs/dependency-audit.md)).
- **Release:** v2.1.0 ([docs/release-notes-v2.1.0.md](docs/release-notes-v2.1.0.md)).
- **Licence:** No open-source licence has been granted at this time.

Built for Atlassian Codegeist 2026 (Apps for Software Teams). All demo data is fictional.
