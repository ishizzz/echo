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
