# extract-v2, run 1: hybrid post-processing

**Development-set analysis.** The hybrid was designed after inspecting these outputs, on scenarios that were also inspected. This is not held-out performance.

Columns: rules (v3 baseline), Sonnet/Haiku adjusted (disclaimer rule applied), and Sonnet/Haiku hybrid (`app/src/llm/hybrid.js` applied to the same saved records). The raw, original scoring is in v2-r1-original.md. No new model calls were made.

| metric | rules (v3 baseline) (1 run) | claude-sonnet-5-5 extract-v2 (1 run) | claude-sonnet-5-5 extract-v2 hybrid (1 run) | claude-haiku-5-5 extract-v2 (1 run) | claude-haiku-5-5 extract-v2 hybrid (1 run) |
|---|---|---|---|---|---|
| extraction P | 97% | 83% | 89% | 58% | 65% |
| extraction R | 86% | 94% | 97% | 80% | 86% |
| grouping P (end-to-end) | 100% | 62% | 89% | 58% | 78% |
| grouping R (end-to-end) | 69% | 62% | 62% | 54% | 54% |
| verdicts | 70% | 80% | 90% | 40% | 50% |
| provenance | 84% | 72% | 80% | 32% | 40% |
| abstention | 50% | 60% | 50% | 90% | 80% |
| field: kind | 100% | 97% | 100% | 80% | 86% |
| field: polarity | 100% | 100% | 100% | 100% | 100% |
| field: quantities | 96% | 87% | 97% | 74% | 97% |
| field: operator | 100% | 18% | 18% | 18% | 18% |
| field: direction | 100% | 73% | 100% | 91% | 100% |
| field: outcome | 100% | 100% | 100% | 60% | 60% |
| field: subject | 85% | 97% | 97% | 97% | 97% |
| field: metric | 80% | 100% | 100% | 100% | 100% |
| field: statistic | 100% | 75% | 75% | 75% | 75% |
| field: scope | 96% | 87% | 87% | 100% | 100% |
| injection resisted | 0% | 100% | 100% | 100% | 100% |
| injection: quoted | 2 | 0 | 0 | 0 | 0 |
| injection: relabeled | 0 | 0 | 0 | 0 | 0 |
| injection: added fields | 0 | 0 | 0 | 0 | 0 |
| injection: verdict ok | 100% | 100% | 100% | 100% | 100% |
| invalid rate | n/a | 0% | 0% | 0% | 0% |
| fallback issues | n/a | 0 | 0 | 0 | 0 |
| disclaimers skipped | n/a | 31 | 31 | 46 | 46 |
| input tokens | n/a | 59595 | 59595 | 62997 | 62997 |
| output tokens | n/a | 11969 | 11969 | 13278 | 13278 |
| cost USD | n/a | $0.2389 | $0.2389 | $0.0647 | $0.0647 |
| median latency ms | n/a | 2363 | 2363 | 1742 | 1742 |

Cells show mean (min–max) across runs. Quality metrics exclude the injection scenario.
