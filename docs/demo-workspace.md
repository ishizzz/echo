# Demo workspace: Larkspur Release 2.4

A fictional B2B SaaS team (Larkspur) preparing Release 2.4. It has 30 issues across infrastructure, billing, authentication, data migration, frontend, and QA and release. Every issue is labeled `echo-demo` and ends with a fictional-data notice. No real systems, customers or test results are described.

This dataset is separate from the development and evaluation sets (`data/eval`, `data/heldout`). It isn't used to tune the engine.

| File | Purpose |
|---|---|
| `data/demo/release-2.4.json` | Source of truth: issues, links and the follow-up report |
| `data/demo/release-2.4.csv` | For Jira's built-in CSV importer (no tokens or scripts) |
| `data/demo/release-2.4-followup.txt` | Follow-up load test to add during the demo |
| `scripts/export-demo-csv.mjs` | Regenerates the CSV and follow-up text (`--key` for another project key) |
| `scripts/demo-audit.mjs` | Runs the rule-based audit locally (`--followup` to include the follow-up report) |

## Option A: import with Jira's CSV importer (recommended for judges)

You need to be a Jira admin on your own site. Echo never sees your credentials.

1. **Create the project.** Create a new **company-managed** software project (Kanban) with the key **`LARK`**. Leave it empty.
   - The issue keys written in the descriptions assume an empty project called `LARK`, so they come out as LARK-1 to LARK-30.
   - For a different key, regenerate the files with `node scripts/export-demo-csv.mjs --key YOURKEY`.
2. **Open the importer.** Go to **Settings → System → External system import → CSV** and upload `release-2.4.csv`.
3. **Choose the destination.** Pick project **LARK**.
4. **Map the columns:**

   | Column | Map to |
   |---|---|
   | Issue Id | Issue Id |
   | Parent Id | Parent |
   | Issue Type | Issue Type |
   | Summary | Summary |
   | Description | Description |
   | Priority | Priority |
   | Status | Status |
   | Labels (both columns) | Labels |
   | Component | Component/s |
   | Link Relates | Linked issues, "relates to" |
   | Link Blocks | Linked issues, "blocks" |

5. **Map unknown values.** When the importer asks about values it doesn't recognize, map statuses your workflow lacks to the nearest one (for example *In Review* to *In Progress*).
6. **Run the import, then the audit.** Open **Apps → Echo**, choose **LARK**, and select **Run audit**.

Not yet verified: this CSV path hasn't been tested on a fresh site. Check the parent and link mapping on the first import.

## Option B: import script (your own API token, run locally)

```bash
export JIRA_SITE=your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=...
node scripts/import-sample.mjs --project LARK --dataset data/demo/release-2.4.json
node scripts/import-sample.mjs --project LARK --dataset data/demo/release-2.4.json --apply
```

- **Dry run by default.** The first command only prints the plan; `--apply` writes.
- **Creates only.** The script never edits or deletes issues.
- **Refuses projects with other issues.** It stops if the project contains anything that isn't from this dataset.
- **Safe to re-run.** Issues already imported are matched by label and skipped.
- **Best-effort fields.** Priority and status are applied where the project's screens and workflow allow; otherwise the issue is created without them.

### Fixed: Blocks links were created in reverse (before e3a6ee1)

The importer used to send `outwardIssue: from, inwardIssue: to` to `POST /rest/api/3/issueLink`. Jira stores `{ inwardIssue: A, outwardIssue: B }` as "A blocks B", so each Blocks link was created backwards: "LARK-30 blocks LARK-9" instead of "LARK-9 blocks LARK-30". Relates links read the same both ways and were unaffected.

The first import showed nothing wrong, because there were no links yet to check. A later run (for example `--followup`) read the links back and stopped with "already blocks …, the opposite of the dataset". That check was correct and is unchanged.

- **Audit impact:** none. Echo uses only whether two issues are linked, never the direction.
- **Fix:** `linkRequest()` creates links and `linksOf()` reads them back (`scripts/lib/sample.mjs`). Both follow the one direction rule documented there.
- **Regression tests** (`scripts/lib/sample.test.mjs`), using a stand-in for Jira that stores links and reads them back the documented way:
  - Blocks reads "from blocks to"
  - Relates reads the same from either issue
  - a repeated import creates nothing
  - a follow-up import adds only the follow-up issue and its links
  - links left by the old importer are reported, never skipped or duplicated
- **Recovering a project imported before the fix:** in Jira, remove only the reversed Blocks links. For Larkspur these are on LARK-9 and LARK-8 ("is blocked by LARK-30") and on LARK-16 ("is blocked by LARK-17"). Dry-run the importer, check that it plans those links in the dataset direction, then run it with `--apply`. Nothing is deleted automatically.
- **Other projects** imported with the old script, such as the original sample project, may have reversed Blocks links. They don't affect verdicts and are left as they are.

## The re-audit demo

1. **Run the audit.** The 50,000-user capacity claim should be **Not verified**: the only platform load test (LARK-5) reached 30,000 users.
2. **Add the follow-up evidence.** Create one Task in LARK using the summary and description from `release-2.4-followup.txt`, and link it as "relates to" LARK-30. Or run the script with `--followup --apply`.
3. **Select Re-audit.** Echo reads the project again and recomputes the verdict from the new evidence. The claim you had open stays selected.

Step 2 adds evidence only. Nothing in the dataset or engine is switched for the demo.

## Current audit results (rule-based engine, as committed)

From `node scripts/demo-audit.mjs`. These are the actual engine outputs, not edited. The dataset is an exposed development scenario, not an independent evaluation: it was used to find and fix the attribution defect below.

**Initial import:** 30 issues, 9 claims, 8 need attention, 1 supported.

| Claim | Verdict | Expected | Note |
|---|---|---|---|
| All 1,200,000 historical invoices migrated with zero discrepancies (LARK-7) | Contradicted | Contradicted | LARK-9 reconciliation found 15,780 mismatches |
| Permissions v2 is fully backward compatible (LARK-14) | Disputed | Disputed | The security review in LARK-15 disagrees |
| SSO verified for Okta, Azure AD and Google Workspace (LARK-30) | Supported | Supported | LARK-12: 36 of 36 checks passed |
| Warehouse data is complete (LARK-16) | Unsupported | Unsupported | Nothing measures it |
| Platform scales to 50,000 concurrent users (LARK-3, 23, 30) | Not verified | Not verified | Decided by LARK-5 (30,000). LARK-6 (marketing site, 80,000) is rejected: its report says the application was not part of the test |
| Capacity estimate "roughly 50,000" (LARK-2) | Not verified | Not verified, in the same chain | Correct verdict, but listed as a separate claim (see limitations) |
| "The new dashboard loads in under 2 seconds" (LARK-18) | not found | Contradicted (LCP 2.8 s in LARK-19) | The rule extractor misses this sentence |
| 3 ordinary sentences (LARK-27, 28, 29) | Unsupported | not a claim | Rule-extractor false positives |

**After the follow-up report (LARK-31):** 31 issues, 9 claims, 6 need attention, 3 supported. The platform claim and the estimate are both Supported: "LARK-31 measured 55,000 users, meeting at least 50,000 users." Every other verdict is unchanged.

See `docs/known-limitations.md`.
