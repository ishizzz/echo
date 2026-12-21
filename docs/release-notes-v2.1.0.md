# Echo 2.1.0 release notes

**Released:** December 19, 2026, to production (tag `v2.1.0`, commit 1f81437). It replaces 2.0.0.

**Permissions:** unchanged (`read:jira-work`, `storage:app`). On the installation we tested, 2.0.0 updated to 2.1.0 automatically, with nothing to approve again.

## Audit workspace

- **One workspace** for each project: a rule-based or AI result in the same view, with no second dashboard stacked below.
- **Re-audit** in the header. It re-reads the project, keeps the selected finding open, and widens the filter if the finding's verdict moves it out of the current one.
- **Finding detail, most important first:** verdict, claim, a one-line assessment, the claimed vs measured bars, then the next step.
- **Progressive disclosure:**
  - Exact quotes and qualification reasons, the claim history and links, and "Considered, not counted" are collapsed until opened.
  - Evidence that decides the verdict is shown separately from earlier or partial evidence.
- **Next steps and validation tasks:**
  - Each finding that needs attention gets a specific next step and an "Open <issue>" button, which opens a new tab.
  - A draft validation task can be copied into Jira. Echo never creates issues.
- **Clickable Jira keys** open the source issue in a new tab. Keys in the demo are marked as samples.
- **Clearer coverage and limits:**
  - A coverage line says how claims were found, that extraction may miss some, and that verdicts don't judge release safety.
  - Supported findings are worded for that claim only.
  - Findings are ordered: contradicted, disputed and confident-but-unproven first.
- **Shorter first-run guidance**, with a button that opens the demo. The demo opens on Release 2.4 readiness.

## Evidence engine (v2)

- **Measurement attribution:** each measurement is tied to the system it tested, using its own wording, then a single test description in the issue, then the issue summary. Ambiguous measurements can't support a claim, and "X was not part of this test" excludes X. This fixes a false Supported, where a marketing-site test supported a platform capacity claim.
- **Metric outcomes:** a metric name such as "error rate" is read as a measurement, not a failure, and a breached limit fails only its own metric.
- These two fixes changed no saved-dataset verdicts or false-Supported counts compared with the v2 engine before them. The overall v1-to-v2 changes are in [evaluation.md](evaluation.md).

## Safety

- **Fail-closed environment check:** paid AI calls now require the environment type `DEVELOPMENT`, read from the Forge runtime rather than from the request. A missing or unknown type is refused.
- **No change in production:** no AI calls, no storage writes and no Echo variables, as before.

## Documentation and tooling (not part of the app)

- Larkspur demo workspace: a fictional release of 30 issues, plus a 31st validation result added during the demo, with a CSV export and an import script.
- **Importer fix:** Blocks links were created in reverse; they are now created the way Jira reads them back, with regression tests.
- New docs: privacy policy, dependency audit, known limitations, installation test reports, live AI test report, architecture, evaluation, judge quick-start.

## Known limitations

See [known-limitations.md](known-limitations.md). In particular:

- the rule extractor misses some wording and flags some instructions and disclaimers as claims
- test environment versus production scope is not checked
- inferred relationships show creation order, not who copied whom
