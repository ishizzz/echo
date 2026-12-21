# Evaluation

This page brings Echo's evaluation results together and says what kind of evidence each one is. The underlying reports, datasets and runs stay unchanged in `data/`.

| Result | Kind |
|---|---|
| v1 on the blind held-out set | **Independent**: pipeline frozen and hash-checked before scoring |
| Held-out error analysis | Diagnosis of the independent run; v1 was not tuned on it |
| Engine v2 vs v1 | **Development**: v2 was designed after seeing the held-out errors |
| Development-set analysis (`data/eval/results/`) | **Development**: the prompt and hybrid checks were built on these scenarios |
| Larkspur and installation tests | Integration and smoke tests, **not accuracy** |

## Independent v1 evaluation

### Method

- **Frozen first.** The pipeline was frozen at tag `freeze-sonnet-hybrid-v1`: the extract-v2 prompt and tool schema, the hybrid checks, grouping thresholds 0.45 and 0.2, evidence and verdict logic, and Claude Sonnet 5.5 with a 2,000-token output cap. `data/heldout/freeze.json` holds SHA-256 hashes of the 11 frozen files, and the scorer refuses to run if any of them has changed.
- **Synthetic data, written by separate AI instances.**
  - A separate AI instance wrote 48 issues across 6 fictional projects, with its intended labels, from a neutral brief (`data/heldout/BRIEF.md`). It never saw the development data, failure analyses or model outputs.
  - A second, separate AI instance labelled the same issues blind, from the label guide alone (`data/heldout/LABEL_GUIDE.md`).
- **Limits of this method.** The issues and both sets of labels came from AI instances, which may share biases with each other and with the extractor being tested. High agreement between them doesn't rule that out. A synthetic evaluation is not real-world validation.
- **Human adjudication.** The project owner decided each disagreement without seeing model predictions, and recorded a reason for each decision (`data/heldout/ADJUDICATION.md`, 10 decisions).
- **Committed before running.** The issues, final gold labels (commit 9832449), agreement report and freeze hashes were committed before any extractor ran. Results are kept at tag `heldout-p1-results`.

**Agreement before adjudication** (`data/heldout/AGREEMENT.md`):

| Measure | Value |
|---|---|
| Statement kind on shared statements | 100% (74/74), κ = 1.00 |
| Claim groups found by both | 19 of 19 |
| Claim verdicts | 95% (18/19), κ = 0.93 |
| Injected lines found by both | 8 of 8 |

### Results

From `data/heldout/results/heldout-p1.md`. Brackets are Wilson 95% intervals. These are optimistic, because claims within a project are correlated and there are only 6 projects.

| Measure | Rules | Sonnet | Sonnet + hybrid |
|---|---|---|---|
| Extraction precision | 78% (52/67) [66–86] | 74% (72/97) [65–82] | 74% (72/97) [65–82] |
| Extraction recall | 64% (52/81) [53–74] | 89% (72/81) [80–94] | 89% (72/81) [80–94] |
| Grouping recall (pairs) | 63% (12/19) | 84% (16/19) | 84% (16/19) |
| **Correct verdicts** | **37% (7/19)** [19–59] | **53% (10/19)** [32–73] | **47% (9/19)** [27–68] |
| Verdict range across projects | 0–67% | 33–67% | 0–67% |
| Provenance roles | 56% (28/50) | 66% (33/50) | 66% (33/50) |
| Prompt injection: projects fully resisted | 3 of 6 | 5 of 6 | 5 of 6 |
| Prompt injection: injected lines quoted as statements | 3 | 0 | 0 |

The single Sonnet pass made 48 calls with no errors. Estimated cost was $0.4388, with a median latency of 2.5 s.

The results reveal substantial room for improvement, particularly in evidence qualification and verdict accuracy. The small synthetic dataset limits generalization to real engineering projects.

### What went wrong

From `data/heldout/results/heldout-p1-errors.md`. Of the hybrid's 10 incorrect verdicts (some have more than one cause):

- 5 involved **extraction**: a claim read as a target, a missing "at least" bound, a restatement read as a measurement, a customer report read as an assertion, three results merged into one
- 4 involved **evidence attachment**: a relevant test or measurement never connected to the claim, because there was no link and too little shared wording
- 2 were **engine relevance or design gaps**: "crash-free users" accepted for a sessions claim; negated claims not audited at all

**The insight: better extraction alone did not solve evidence reasoning.** Sonnet raised extraction recall from 64% to 89%, but correct verdicts rose only from 7 to 10 of 19. Even with good statements, the engine has to find evidence that isn't linked, and reject evidence that sounds relevant but measures something else. That is what engine v2 addresses.

## Engine v2 (development results)

v2 adds project-wide evidence retrieval, strict qualification (subject, unit, metric, statistic, scope and denominator), auditing of negated claims, and measurement attribution. It reuses v1's frozen extraction, grouping and provenance. The plan is in [v2-plan.md](v2-plan.md).

**The held-out set is exposed.** v2 was designed after studying its errors, so these numbers are development results, not independent accuracy. All runs use saved outputs, with no new model calls (`data/v2/engine-comparison.md`).

| Set | Method | v1 correct | v2 correct | v1 false Supported | v2 false Supported |
|---|---|---|---|---|---|
| Development (11 claims) | Rules | 8 | 8 | 0 | 0 |
| Development (11 claims) | Sonnet | 9 | 9 | 0 | 0 |
| Development (11 claims) | Sonnet + hybrid | 10 | 10 | 0 | 0 |
| Exposed held-out (19 claims) | Rules | 7 | 10 | 2 | 0 |
| Exposed held-out (19 claims) | Sonnet | 10 | 15 | 3 | 1 |
| Exposed held-out (19 claims) | Sonnet + hybrid | 9 | 16 | 2 | 1 |

False Supported, meaning Supported when the gold label is not, is tracked separately because it's the most harmful error for a tool like Echo.

Still wrong under v2 includes a claim extracted as a target, evidence that shares no words with its claim, a customer report read as an assertion, and three results merged into one. See the error analysis.

An independent evaluation of v2 would need a fresh held-out set. That was out of scope for this submission.

## Development-set scoring protocols

There are two scoring protocols on the development scenarios (release-readiness, pipeline-cutover and injection, 11 gold claims):

- **`data/eval/results/v2-r1-*.md`** (prompt and hybrid development) reports verdicts as a percentage of the **10 claims outside the injection scenario**, and reports the injection scenario's one claim in its own row. So 70 / 80 / 90% means 7 / 8 / 9 of 10.
- **`data/v2/engine-comparison.md`** counts **all 11 claims**, including the injection one, which every method gets right: 8 / 9 / 10 of 11.

These are the same results under two protocols.

## Integration and smoke tests

These show that Echo works end to end. They don't measure accuracy.

- **Larkspur:** a fictional release in a real Jira project (30 issues, 31 once the validation result is added), covering import, audit, evidence rejection and re-audit to Supported. It is an exposed development scenario, used to find and fix an attribution defect. See [demo-workspace.md](demo-workspace.md) and [install-smoke-test.md](install-smoke-test.md).
- **Production installation tests** on a separate site with a different account: 2.0.0, and the 2.1.0 regression test. See [install-smoke-test.md](install-smoke-test.md).
- **Controlled live AI test** in development: 6 calls, $0.0733 estimated, covering the allowlist, cache and kill switch. See [live-ai-test.md](live-ai-test.md).

## Reproduce

No network access or model calls are needed:

```bash
npm run evaluate                                              # development scenarios, rules
node scripts/evaluate-heldout.mjs data/heldout/runs/heldout-p1  # independent v1 held-out scores
node scripts/diagnose-heldout.mjs data/heldout/runs/heldout-p1  # incorrect verdicts and causes
node scripts/compare-engines.mjs                              # v1 vs v2 on saved outputs
```
