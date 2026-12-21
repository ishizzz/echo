# Sample data

> **Status (December 19, 2026):** this 10-issue sample is the original development scenario. The main demo is now the 31-issue Larkspur release in [demo-workspace.md](demo-workspace.md), which uses the same importer.

`data/sample/release-readiness.json` is a synthetic Release 2.4 scenario: 10 issues, 7 links.
Test results and the incident are labeled `SYNTHETIC SAMPLE` and every description ends with a synthetic-data notice.

| Id | Type | Role |
|----|------|------|
| S1 | Epic | Release 2.4 readiness |
| S2 | Task | Origin: untested 50k user estimate |
| S3 | Story | Repeats the claim, cites S2 |
| S4 | Story | Strengthens to "supports 50,000", cites S3 |
| S5 | Task | Synthetic load test: only 30k measured |
| S6 | Task | Checklist: "Capacity: verified" |
| S7 | Story | SSO claim; supported providers are Okta, Azure AD and Google only |
| S8 | Task | Synthetic SSO test results covering all three providers (supports S7) |
| S9 | Story | Payments migration: "all records reconciled without discrepancies" |
| S10 | Bug | Synthetic incident contradicting S9 |

## Import

1. In Jira, create a **dedicated** test project (e.g. key `ECHO`, Scrum template). It needs Epic, Story, Task and Bug issue types.
2. Create an API token at id.atlassian.com → Security → API tokens. Keep it in your shell only.
3. Dry run (read-only, prints the plan):

   ```bash
   export JIRA_SITE=your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=...
   npm run import-sample -- --project ECHO
   ```

4. If the plan looks right, apply:

   ```bash
   npm run import-sample -- --project ECHO --apply
   ```

Re-running is safe. Issues are matched by the `echo-sample-<id>` label and skipped if present; links are skipped if already there in either direction. Existing issues are never edited. Only issues in the given project are touched.

## Jira API calls

| Call | Purpose |
|------|---------|
| `GET /rest/api/3/project/{key}` | Check the project exists |
| `GET /rest/api/3/issue/createmeta/{key}/issuetypes` | Check issue types |
| `GET /rest/api/3/issueLinkType` | Check link types |
| `POST /rest/api/3/search/jql` | Find already-imported issues |
| `POST /rest/api/3/issue` | Create issues (`--apply` only) |
| `POST /rest/api/3/issueLink` | Create links (`--apply` only) |

Link direction: `{ inwardIssue: A, outwardIssue: B }` creates "A blocks B". See the fixed importer bug in `docs/demo-workspace.md`.
