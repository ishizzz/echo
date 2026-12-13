# Echo

Assumption and evidence auditor for Jira. Flags claims treated as fact without supporting evidence.

## Structure

- `app/` — Atlassian Forge app (Jira global page)
- `engine/` — claim extraction, matching, provenance, evaluation
- `data/` — sample and annotated Jira data
- `tests/`
- `docs/`
- `scripts/` — sample data importer ([docs/sample-data.md](docs/sample-data.md))

## Tests

```bash
npm test
```

## Evaluation

Scores the engine against hand-labeled scenarios. Inputs are in `data/sample` and `data/eval`; expected labels are in `data/annotated`.

```bash
npm run evaluate
```

Reports extraction and grouping precision/recall, verdict accuracy, provenance accuracy and abstention rate.
Rule-engine baselines are saved in `data/eval/baseline-rules-*.json` (`npm run evaluate -- --json`). The schema is in [docs/claim-schema.md](docs/claim-schema.md), AI options are in [docs/ai-extractor-options.md](docs/ai-extractor-options.md), and the Forge LLM proof of concept is in [docs/llm-extraction.md](docs/llm-extraction.md).
