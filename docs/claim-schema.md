# Claim schema and extractor interface

Echo splits an audit into two parts:

1. **Extraction** turns each Jira issue into structured claims. This is the only part that reads language, and the only part an AI model may ever do.
2. **Analysis** groups claims, traces provenance, compares claims with measurements and assigns verdicts. This part is deterministic and never uses a model.

The contract between the two is the `Claim` object, defined in [`app/src/engine/claim.js`](../app/src/engine/claim.js).

## Extractor interface

```js
/** @type {(issue: NormalizedIssue) => Claim[]} */
function extractor(issue) { ... }

auditIssues(issues, { extractor }); // defaults to the rule-based extractClaims
```

- It is called once per issue and must be synchronous. An async extractor must be run ahead of time, with its results passed in through a wrapper.
- `NormalizedIssue` is the output of `normalizeIssue` in [`app/src/jira/normalize.js`](../app/src/jira/normalize.js). The fields an extractor uses are `key`, `summary`, `description` (plain text), `issueType` and `links`.
- Every returned claim is checked with `validateClaim(claim, issue)`. Invalid claims are dropped and counted in `audit.stats.invalid`, so they are never used silently.
- An extractor must **not** assign verdicts, statuses, provenance roles or evidence links. Those fields don't exist in the schema.

## Claim

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `${issueKey}#${n}`. Unique within an audit. |
| `issueKey` | string | The issue the statement comes from. Must match the issue passed in. |
| `field` | `'summary' \| 'description'` | Where the quote is. |
| `text` | string | **An exact quote** from that field. Whitespace may differ, nothing else. Validation rejects paraphrases. |
| `kind` | `'assertion' \| 'target' \| 'measurement' \| 'limitation'` | See below. |
| `polarity` | `'affirmed' \| 'negated'` | `negated` for "does not support X". Only meaningful for assertions. |
| `quantities` | `Quantity[]` | Numbers with units in the quote. May be empty. |
| `certainty` | `{ level: 'low' \| 'medium' \| 'high', cue: string \| null }` | How sure the wording sounds. `cue` is the word that shows it ("roughly", "verified"). |
| `outcome` | `'pass' \| 'fail' \| 'recovered' \| null` | For measurements only: did the check pass or fail, or fail and then recover (flaky, passed on retry). |
| `refs` | string[] | Other issue keys the issue mentions. |
| `extractor` | string | `'rules'`, or `forge-llm:<model>:<prompt version>`. |
| `about` | `About`, optional | What the statement is about. Rules leave it out. See below. |

### Kinds

| Kind | Example | What analysis does with it |
|---|---|---|
| `assertion` | "The platform supports 50k concurrent users." | Grouped, traced and audited. |
| `target` | "Must sustain 20,000 records per second by Q3." | Listed under goals. Not audited as fact. |
| `measurement` | "Ingest p95 latency measured at 240 ms." | Used as evidence. Any issue with one is an evidence issue. |
| `limitation` | "Runs above 30,000 users were not executed." | Shown with the evidence or claim as a caveat. |

A hedged estimate ("should handle roughly 50k") is an `assertion` with `certainty.level: 'low'`, not a target.

### Quantity

| Field | Type | Meaning |
|---|---|---|
| `value` | number | `50k` becomes `50000`. |
| `unit` | string | One of `users`, `ms`, `percent`, `records`, `checks`, `rps`. |
| `bound` | `'min' \| 'max' \| null` | `min` = at least, `max` = at most, `null` = no bound stated (exact readings, plain numbers). The rule extractor always picks a direction. |
| `strict` | boolean | `true` when the limit itself does not count ("under 200 ms", "more than 5k"). |
| `text` | string | The matched number as written. |

With no comparison word, `ms` and percentages of bad things (errors, loss) are `max`. Everything else is `min`. Plain numbers are inclusive.

### About (optional)

| Field | Type | Meaning |
|---|---|---|
| `subject` | string | The system or component, e.g. "ingest service". |
| `metric` | one of `latency`, `throughput`, `error rate`, `cpu`, `memory`, `availability`, `coverage`, `other`, or null | |
| `statistic` | one of `p50`, `p90`, `p95`, `p99`, `avg`, `median`, `max`, or null | |
| `scope` | one of `production`, `staging`, `development`, `test environment`, `single node`, `canary`, or null | |

When present, the subject's words are added to the claim's matching words, and the metric, statistic and scope replace the ones read from the text. This is how an extractor can link paraphrases ("ingestion tier" and "ingest service") that share few words.

## What analysis derives (not part of the schema)

These are computed from `text`, so every extractor gets the same treatment:

- **Tokens** for grouping, weighted by how rare each word is in the project.
- **Profile** for evidence matching: subject words, metric, statistic and scope. A measurement only counts toward a claim if the metric (latency vs CPU), statistic (p95 vs p50) and scope (production vs staging) don't conflict, and the subject overlaps ("ingest" vs "dashboard"). If equally good matches disagree, the evidence is reported as ambiguous.

## Audit output

`auditIssues` returns:

- `claims[]`: every group with at least one affirmed assertion. Each has a `status` (`supported`, `unverified`, `unsupported`, `contradicted` or `disputed`), its `members` (claim ids), `provenance` and `dimensions`.
- `targets[]` and `negated[]`: listed, not audited.
- `statements[]`: every structured claim. Only returned with `{ includeStatements: true }`.
- `stats`: the counts, including `invalid`.

Related: [architecture.md](architecture.md), [evaluation.md](evaluation.md).
