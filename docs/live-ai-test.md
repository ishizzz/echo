# Controlled live AI integration test

A manual, budget-capped check that the live AI-enhanced audit works end to end in the development environment, and that its safeguards hold. It is an integration test, not an accuracy benchmark.

- **Date:** 2026-12-19
- **Builds:** development 4.20.0 to 4.23.0 (variable changes only after 4.20.0)
- **Model:** Claude Sonnet via Forge LLMs, pipeline frozen at `freeze-sonnet-hybrid-v1` plus engine v2
- **Project:** AIT (id 10035), five issues from the Larkspur demo (`data/demo/ai-test.json`)
- **Approved additional spend:** $0.25, inside the unchanged $2.00 application ceiling

## Configuration

- **Development only:** `ECHO_LLM_LIVE=on` and `ECHO_LLM_LIVE_PROJECTS=10035`, together with the existing account and installation pins.
- **Production:** no Echo variables throughout; still on 2.0.0.
- **Environment check:** paid calls require the environment type `DEVELOPMENT`, read from the Forge runtime. A missing or unknown type is refused (288f892).

## Results

| Check | Result | Ledger after (estimated) |
|---|---|---|
| Baseline before the test | — | $0.7740 over 105 calls |
| Non-allowlisted project (LARK) with live AI on | Refused: "AI-enhanced audit is not enabled for this project." No call | unchanged |
| Run 1: AI audit of AIT, 5 issues | 5 calls; result shown as a live AI result | $0.8297 over 110 calls |
| Run 2: same issues again | Served from cache, 0 calls | unchanged |
| Run 3: AIT-3 edited | 1 issue sent, 4 cached | $0.8473 over 111 calls |
| Kill switch (`ECHO_LLM_KILL=on`), AIT-4 edited | No AI run offered: "Paid model calls are switched off (ECHO_LLM_KILL)." | unchanged |

**Additional estimated spend:** $0.0733 of the approved $0.25. Ledger figures are Echo's own estimates of the worst-case reservation, settled to reported usage. Atlassian's billing is the authority.

## After the test

- `ECHO_LLM_LIVE` and `ECHO_LLM_LIVE_PROJECTS` were removed and development was redeployed (4.23.0).
- `ECHO_LLM_KILL=on` was left set, as an extra stop.
- No failed call was retried, and no other paid experiments were run.

## Not covered

- Extraction accuracy (see `data/v2/engine-comparison.md` for development results).
- Live AI on any installation other than the pinned development one. By design it cannot run there.
