# Dependency audit (Dec 19, 2026)

> **Status (December 19, 2026):** the runtime-exposure notes below come from a manual review of Echo's source and the installed packages. They are not a formal reachability analysis, so the advisories should be treated as open until the Forge SDK is upgraded.

`npm audit --omit=dev` in `app/`: 18 advisories (9 high, 9 moderate, 0 critical). All are transitive through Forge SDK packages. Echo's own code imports none of the affected packages. No upgrades were made.

| Package | Severity | Path | Issue |
|---|---|---|---|
| prosemirror-view <1.42.3 | high | @forge/bridge → @atlaskit/adf-schema → @atlaskit/editor-prosemirror | XSS when parsing pasted HTML in an editor |
| markdown-it ≤14.3.2 | high | @forge/bridge → @atlaskit/adf-schema → @atlaskit/editor-prosemirror → prosemirror-markdown | Quadratic-time parsing (DoS) |
| css-what ≤8.0.0 | moderate | @forge/api → @forge/manifest → cheerio → cheerio-select / css-select | Selector injection, stack overflow on deep nesting |
| glob ≤14.0.5, minimatch | moderate | @forge/manifest (via @forge/api, @forge/bridge, @forge/events) | Ignore-pattern bypass, pattern DoS |

The remaining entries (@atlaskit/*, @forge/*, cheerio) are flagged only because they depend on the packages above.

## Runtime exposure

- **Backend (resolver, queue consumer):** `@forge/api` and `@forge/events` reference `@forge/manifest` only in TypeScript declarations (`out/api/*.d.ts`), with no runtime `require`. We found no code path that loads cheerio, css-what or glob when Echo runs.
- **Frontend (UI Kit):** Echo uses `invoke` from `@forge/bridge` and UI Kit components from `@forge/react`. It renders no rich-text editor, no ADF, no HTML and no Markdown. Issue text is shown only as plain `Text` content.
- **Issue descriptions:** `src/jira/normalize.js` converts ADF to plain text with its own code and imports nothing.
- **Advisory conditions not met:** the prosemirror-view XSS needs an editor view parsing attacker HTML, and the markdown-it DoS needs Markdown rendering. Echo's code paths do neither.
- **Dev-only:** glob 7 via eslint is a lint tool and is not deployed.

Based on this review, we expect the residual risk to be low. It would change if a future version of Echo renders rich text or Markdown.

## Why the upgrades are deferred

- npm's suggested fixes are semver-major moves of the Forge SDK: `@forge/bridge` 5.8.0, `@forge/react` 10.8.0, `@forge/events` 3.0.13. Some of those are *downgrades* from the pinned `-next` versions the UI depends on.
- That would mean retesting every screen days before submission, for packages Echo doesn't execute.
- Plan: after the hackathon, move to the next stable Forge SDK releases that clear these advisories, then rerun the tests and `npm audit`. Any upgrade needs explicit approval first.
