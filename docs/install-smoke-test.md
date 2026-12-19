# Independent production installation smoke test

A manual check that the public production build installs and works end to end on a site other than the developer's. It is a smoke test, not an accuracy benchmark: it used a handful of hand-made issues.

- **Date:** 2026-12-19
- **Build:** production 2.0.0, installed from the public installation link
- **Site:** a separate Jira Cloud site, using a different Atlassian account from the developer's

## Verified

- The public installation link installs the app.
- App navigation and first-run guidance appear; the Developer tab is hidden.
- The recorded AI demo loads.
- The live rule-based audit runs on newly created issues.
- Evidence is found without explicit Jira links.
- The deciding evidence is quoted exactly, with the claimed vs measured comparison.
- The resolution loop works:
  - KAN-4 claimed 5,000 concurrent users and KAN-5 measured 3,000, giving **Not verified**.
  - KAN-6 was added with a passing 6,000-user test; after a re-audit the claim was **Supported** and moved to the Supported tab.

## Not covered

- Accuracy on realistic projects. See `data/v2/engine-comparison.md` for development results.
- Live AI, which is off in production.
- The Stage 4 workspace changes, which were not in production 2.0.0.

# Live integration acceptance: Larkspur workspace

A manual end-to-end run of the Larkspur demo workspace in a real Jira project on the development site. It checks that the import, audit and re-audit loop work against actual Jira. It is not an accuracy benchmark: Larkspur is an exposed development scenario, and it was used to find and fix the attribution defect.

- **Date:** 2026-12-19
- **Build:** development 4.18.0
- **Project:** a dedicated LARK project

## Import

- The initial import created 30 issues and 12 links.
- Three Blocks links had been created in reverse by the old importer (see the importer bug in `demo-workspace.md`). They were removed by hand and recreated by the fixed importer.
- The follow-up import added LARK-31 and five links, including the three corrected Blocks links.
- A final dry run found 31 existing issues and 14 existing links, with nothing to add and no errors.

## Audit and re-audit

- The live rule-based audit quoted evidence exactly, and Jira keys opened the source issues.
- Evidence qualification worked: the unrelated 80,000-user marketing-site test was rejected.
- Certainty escalation was shown, and the validation task was generated.
- After LARK-31 was added, a re-audit changed the 50,000-user capacity claim from Not verified to Supported, decided by LARK-31's 55,000-user measurement.
- The selected finding stayed open, and the filter switched to All. Earlier evidence was kept, unrelated evidence stayed excluded, and the validation task was removed.
