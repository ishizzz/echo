# Judge quick-start

About 2 minutes for the demo and 3–5 minutes for the live walkthrough. You need a Jira Cloud site where you can install apps.

## 1. Install

- **Installation link:** [Install Echo in your Jira site](https://developer.atlassian.com/console/install/1946ccee-21b0-4381-8546-7a10e08c5006?signature=AYABeK0Db0YIt3vY7X4r761Pg%2FsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBaynK8xQil3gC6xKAJ0IlUQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJDUxh2jPCBahLrysAIBEIA7TU%2BdFeGy%2By3jOYHMBSGh3qQuNcecatXlK5INHAD2iSWxl%2BKb4O2k2M6w0YkwDF0ar12AUK8OoStpDYAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFMToyRz%2BqQVOpXGuhF3IKEAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDgtqtpGSeSgYcOZOAgEQgDvxxwkvz0e9zdr5qrA1wdeAwlYiyGRcEyQlbd18kVDWCYZmX2TE6R5%2BcRkjp2mUhRBwzazq4jw%2FV%2FTpFgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAT037AVS8E2XVvhK2jakXxsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy94uCIS%2FZB%2FZ4impcCARCAO%2BvrNCttVW%2F9u%2BJrSuOmtAIeHSuYjFx8Nf6wxluHGtXbbP8df6p4FzNXH5amPRHCSiwVEo9WBltFS0pyAgAAAAAMAAAQAAAAAAAAAAAAAAAAABLFxYmmQfLY7kFZuB8yxRH%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIZIiYh4AhoEtjIEP4zouA3R7AIm3UDriq4xd2Sci%2Bm5EtICgRuZIGr2K0WiQ6AT1ZxBRNy1Lnz0ILYaeud26prcTg%3D&product=jira)
- Echo asks for two permissions: **read Jira work** and **app storage**. It reads issues as you, never changes them, stores nothing in a production installation, and declares no external egress.
- After installing, open **Apps → Echo** from Jira's top navigation.

## 2. See a full audit with no setup (2 minutes)

1. On the **Live audit** tab, select **No project with claims yet? Explore the demo**, or open the **Explore demo** tab.
2. **Release 2.4 readiness** opens by default: fictional issues, with claims extracted earlier by Claude Sonnet and replayed. No model is called.
3. Open **"Platform scales to 50,000 concurrent users"**. It is **Not verified**:
   - The claim grew more certain as it was restated.
   - A load test reached only 30,000 users.
   - The next step says what test would settle it.
4. Open **Show exact quotes and reasons** and **Show considered, not counted** to see why each piece of evidence was or wasn't counted.

## 3. Audit your own issues (3–5 minutes)

1. Create a dedicated test project, so the audit isn't mixed with other work, then add two issues:
   - `Checkout API capacity`, with description: `The checkout API supports 1,200 requests per second.`
   - `Checkout API load test run 1`, with description: `Checkout API load test: peak throughput 800 requests per second, error rate 0.1%.`
2. In Echo, open **Live audit**, choose the project and select **Run audit**. The capacity claim is **Not verified**: tested only at 800 requests per second. Try **Show draft validation task**.
3. Add a third issue, `Checkout API load test run 2`, with description: `Checkout API load test: peak throughput 1,500 requests per second, error rate 0.2%. Passed.`
4. Select **Re-audit**. The claim becomes **Supported**, decided by run 2, with run 1 kept as earlier evidence.

The links between issues are optional: Echo finds evidence across the project. A new Jira site's built-in onboarding issues may show up as extra Unsupported findings. That's a known limitation of the rule-based extractor.

## 4. Optional: the full Larkspur release (30 issues, then 31)

The demo release from the README, as real Jira issues. It needs a dedicated, empty, company-managed project; the examples use the key `LARK`.

- **CSV import** (no tokens): use `data/demo/release-2.4.csv` with Jira's CSV importer. This path hasn't been tested on a fresh site yet.
- **Import script** (your own API token, run locally): `scripts/import-sample.mjs`.

Steps for both, and the expected results: [demo-workspace.md](demo-workspace.md).

## What to expect

- **Rule-based in your installation.** Live audits use deterministic rules. AI-enhanced audit is available only on the developer's own development site; the demo shows what AI extraction adds.
- **Verdicts judge claims, not releases.** Supported means the evidence meets that claim as stated. It says nothing about whether the release is safe.
- **Ordering is not proof.** Issues grouped by similar wording are shown in creation order. That doesn't prove who copied whom.
