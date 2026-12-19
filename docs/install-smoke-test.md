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
