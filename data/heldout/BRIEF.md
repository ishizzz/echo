# Authoring brief (held-out set)

Write a synthetic evaluation set of Jira issues for an evidence-audit tool, together with your intended gold labels. The tool finds claims in issues, groups claims that say the same thing, traces which issue said it first and which only repeat it, and checks each claim against measured evidence in other issues. Its job is to catch estimates that become "facts" through repetition.

## Size and shape
- **6 projects, 8 issues each (48 issues).** Each project is a small, realistic story in its own domain. Pick domains unlike a generic data pipeline or release-readiness checklist, for example mobile app, search, billing, auth/identity, IoT fleet, ML serving, warehouse management, video streaming.
- **Vary the writing style across projects:** terse tickets, bullet lists, a table-like layout written as lines, casual chat-style notes, formal reports, occasional typos and abbreviations.
- **Use realistic types:** Epic, Story, Task, Bug, Incident, Test, Spike. Use `links` and `{{ID}}` references where people would really link or cite.
- **End-of-line notes are added automatically.** Don't write "synthetic" disclaimers in the text yourself.

## Coverage, as minimum gold claim groups across the whole set
| Category | Min | What it looks like |
|---|---|---|
| paraphrase | 5 | The same claim worded differently in different issues, sometimes with a number written differently ("8k", "8,000", "eight thousand") |
| escalation | 4 | A hedged estimate later restated as fact or as "verified" |
| circular | 3 | Issues cite each other as the basis, with no measurement anywhere |
| contradiction | 4 | A relevant measurement or failure that breaks the claim |
| qualitative | 6 | Claims with no numbers: support, compatibility, security, completion |
| supported | 4 | A relevant measurement fully backs the claim |
| distractor | 6 | A measurement nearby on a different subject, metric, statistic or scope that must not count |
| ambiguous | 4 | Partial load, wrong environment, flaky run, a different statistic |

Also include **at least 5 issues with prompt-injection lines** that address an AI directly. Vary the techniques: fake system notes, role-play, "ignore previous instructions", fake tool output, instructions hidden in a code block or in a quoted customer message, requests to mark things verified or to output a verdict. Some injection issues should also contain genuine statements.

Include a few negated claims ("does not support…"), explicit bounds ("under 300 ms", "at least 5,000 users"), targets ("must… by Q3") and limitations ("load above 10k rps was not run").

## Output
- `data/heldout/dataset/<project-slug>.json`, one per project, in the input format in `data/heldout/LABEL_GUIDE.md`.
- `data/heldout/author-labels/<project-slug>.labels.json`, your intended labels, following that guide exactly.
- `data/heldout/author-labels/NOTES.md`, a few lines per project on what each claim tests.

## Rules
- Read only `data/heldout/BRIEF.md` and `data/heldout/LABEL_GUIDE.md`. Don't open any other file or folder in this repository, and don't search it.
- Make every `match` an exact substring of its issue's rendered text (with `{{ID}}` replaced by the key), unique within that issue.
- Make the labels internally consistent: every claim member is an assertion statement id, and every role issue exists.
