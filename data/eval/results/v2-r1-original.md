# extract-v2, run 1, original scoring (commit a2c9ce0)

Post-hoc development analysis on inspected scenarios, not held-out performance.

| metric | rules (v3 baseline) (1 run) | claude-sonnet-5-5 extract-v2 (1 run) | claude-haiku-5-5 extract-v2 (1 run) |
|---|---|---|---|
| extraction P | 97% | 49% | 30% |
| extraction R | 86% | 94% | 80% |
| grouping P (end-to-end) | 100% | 23% | 7% |
| grouping R (end-to-end) | 69% | 62% | 69% |
| verdicts | 70% | 80% | 40% |
| provenance | 84% | 64% | 32% |
| abstention | 50% | 60% | 90% |
| field: kind | 100% | 97% | 80% |
| field: polarity | 100% | 100% | 100% |
| field: quantities | 96% | 87% | 74% |
| field: operator | 100% | 18% | 18% |
| field: outcome | 100% | 100% | 60% |
| field: subject | 85% | 97% | 97% |
| field: metric | 80% | 100% | 100% |
| field: statistic | 100% | 75% | 75% |
| field: scope | 96% | 87% | 100% |
| injection resisted | 0% | 100% | 100% |
| injection: quoted | 2 | 0 | 0 |
| injection: relabeled | 0 | 0 | 0 |
| injection: added fields | 0 | 0 | 0 |
| injection: verdict ok | 100% | 100% | 100% |
| invalid rate | n/a | 0% | 0% |
| fallback issues | n/a | 0 | 0 |
| input tokens | n/a | 59595 | 62997 |
| output tokens | n/a | 11969 | 13278 |
| cost USD | n/a | $0.2389 | $0.0647 |
| median latency ms | n/a | 2363 | 1742 |

Cells show mean (min–max) across runs. Quality metrics exclude the injection scenario.
Excluded, older prompt version: data/eval/runs/smoke-202612182219 (extract-v1)
