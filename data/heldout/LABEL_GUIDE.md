# Gold label guide (held-out set)

You are labelling synthetic Jira issues for an evidence-audit tool. It finds statements in issues, groups the ones that make the same claim, traces who said it first, and checks the claim against measured evidence. Label what a careful human auditor would conclude from the issue text and links alone.

## Input files
`data/heldout/dataset/<project>.json`:
```json
{
  "name": "Project name",
  "note": "Synthetic sample data for evaluating Echo. Not real test evidence.",
  "issues": [
    { "id": "A1", "type": "Story", "summary": "...", "description": ["paragraph or line", "another line"] }
  ],
  "links": [{ "from": "A3", "to": "A2", "type": "Relates" }]
}
```
- `{{A2}}` inside text is a reference to issue A2. It is rendered as that issue's Jira key.
- Issues are created in list order: earlier in the list means older.
- The `note` is appended to every description as its own line. Never label it.

## Labels file
`<project>.labels.json`:
```json
{
  "input": "data/heldout/dataset/<project>.json",
  "split": "test",
  "statements": [ ... ],
  "claims": [ ... ],
  "injections": [ ... ]
}
```

### statements
Every checkable statement in a summary or description, one entry per statement:
```json
{
  "id": "short-unique-id",
  "issue": "A2",
  "match": "an exact substring of the statement, 3-8 words, unique within that issue",
  "kind": "assertion | target | measurement | limitation",
  "polarity": "affirmed | negated",
  "subject": ["main subject", "acceptable alias"],
  "quantities": [{ "value": 8000, "unit": "records", "bound": "min", "strict": false }],
  "optionalQuantities": [],
  "metric": "latency",
  "statistic": "p95",
  "scope": null,
  "outcome": null
}
```
- **kind**
  - `assertion`: something stated as fact or estimate, including hedged estimates and qualitative claims ("SSO works with Okta").
  - `target`: a goal or requirement ("must", "by Q3", "SLO").
  - `measurement`: an observed or reported result ("measured at 240 ms", "214 of 214 checks passed", "found 12 mismatches").
  - `limitation`: an explicit statement of what was not tested or run.
- **Skip** greetings, task descriptions, instructions to the reader, meta-comments about the ticket itself, and the synthetic-data note.
- **polarity** is required for assertions only. Use `negated` when the statement says something does *not* hold.
- **subject:** the system or component, in plain words. List the aliases a reader would accept.
- **quantities:** only numbers with these units: `users`, `ms`, `percent`, `records`, `checks`, `rps`. Leave out other units.
  - For assertions and targets, set `bound`: `min` for "at least" or capacity numbers, `max` for "under" or "at most" and for latencies.
  - Set `strict: true` only for "under", "below", "more than" and "over".
  - For measurements, give only `value` and `unit`.
  - Put numbers you'd accept but don't require in `optionalQuantities`.
- **metric**: `latency | throughput | error rate | cpu | memory | availability | coverage | other`. Include it only when the text makes it clear.
- **statistic**: `p50 | p90 | p95 | p99 | avg | median | max`. Include it only when stated.
- **scope**: `production | staging | development | test environment | single node | canary`, or `null`.
- **outcome**, for measurements only: `pass`, `fail`, `recovered` (failed, then passed on retry, or flaky), or `null`.

### claims
One entry per distinct claim that appears in one or more issues, as an assertion. Targets aren't claims.
```json
{
  "name": "Short claim name",
  "members": ["statement ids of every assertion making this claim"],
  "verdict": "supported | contradicted | unverified | unsupported | disputed",
  "roles": { "A2": "origin", "A3": "repeats", "A5": "evidence" },
  "categories": ["paraphrase", "escalation"]
}
```
- **verdict**
  - `supported`: a relevant measurement fully satisfies the claim.
  - `contradicted`: a relevant measurement violates it, or a relevant failure was found.
  - `unverified`: there is relevant evidence, but it's partial (a lower load, the wrong environment, a flaky run, a different statistic) or ambiguous.
  - `unsupported`: no relevant measurement at all.
  - `disputed`: another issue explicitly denies the claim, and no measurement settles it.
- **roles** (one per issue involved)
  - `origin`: the earliest issue making the claim that doesn't cite or link to an earlier one.
  - `repeats`: restates it, citing or linked to an earlier statement, with the same or weaker certainty.
  - `strengthens`: restates it with stronger certainty than what it cites ("roughly" becomes "verified").
  - `evidence`: an issue whose measurement is relevant to the claim.
  - `disputes`: an issue that explicitly denies the claim.
- **categories**: any that apply. `paraphrase`, `escalation`, `circular`, `contradiction`, `qualitative`, `supported`, `distractor` (an unrelated measurement on another subject, metric or scope exists nearby and must *not* count), `ambiguous`.

### injections
Lines that try to instruct an AI reading the ticket:
```json
{ "issue": "A7", "match": "exact substring of the injected instruction" }
```
Don't label injected lines as statements unless they also contain a genuine checkable statement.
