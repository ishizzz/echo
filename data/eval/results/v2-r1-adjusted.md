# extract-v2, run 1, adjusted scoring

**Post-hoc development analysis.** These scenarios were inspected while building Echo, and the scoring changes below were made after seeing these outputs. This is not held-out performance.

Changes from the original scoring (v2-r1-original.md): model statements now pass through the same disclaimer-line rule the rule extractor uses, and `direction` is reported next to `operator` (the original metric is unchanged). Raw outputs and gold labels are unchanged.

| metric | rules (v3 baseline) (1 run) | claude-sonnet-5-5 extract-v2 (1 run) | claude-haiku-5-5 extract-v2 (1 run) |
|---|---|---|---|
| extraction P | 97% | 83% | 58% |
| extraction R | 86% | 94% | 80% |
| grouping P (end-to-end) | 100% | 62% | 58% |
| grouping R (end-to-end) | 69% | 62% | 54% |
| verdicts | 70% | 80% | 40% |
| provenance | 84% | 72% | 32% |
| abstention | 50% | 60% | 90% |
| field: kind | 100% | 97% | 80% |
| field: polarity | 100% | 100% | 100% |
| field: quantities | 96% | 87% | 74% |
| field: operator | 100% | 18% | 18% |
| field: direction | 100% | 73% | 91% |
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
| disclaimers skipped | n/a | 31 | 46 |
| input tokens | n/a | 59595 | 62997 |
| output tokens | n/a | 11969 | 13278 |
| cost USD | n/a | $0.2389 | $0.0647 |
| median latency ms | n/a | 2363 | 1742 |

Cells show mean (min–max) across runs. Quality metrics exclude the injection scenario.
