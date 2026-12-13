// Runs the full audit over normalized issues. Output matches the mock audit shape, so the same UI renders it.
import { extract } from './extract.js';
import { attachEvidence, buildIdf, clusterAssertions } from './match.js';
import { traceProvenance } from './provenance.js';
import { evaluateEvidence } from './evidence.js';
import { CERTAINTY_RANK, cleanForDisplay } from './text.js';

const STATUS_ORDER = { contradicted: 0, unverified: 1, unsupported: 2, supported: 3 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Keep groups worth showing: backed by evidence, repeated across issues, or making a numeric claim.
const isNotable = (c) =>
  c.evidence.length || new Set(c.assertions.map((a) => a.key)).size > 1 || c.assertions.some((a) => a.quantities.length);

function independence(prov, evidenceCount) {
  const total = prov.steps.length + evidenceCount;
  const independent = prov.origins.length + evidenceCount;
  const traced = prov.derived.length ? ` ${prov.derived.join(', ')} trace back to ${prov.origins.join(', ')}.` : '';
  const note = `${plural(total, 'source')}, ${independent} independent.${traced}`;
  if (total === 1) return { level: 'medium', note: 'Single source, nothing else mentions it.' };
  // Repetition is not corroboration: if everything traces to one source, independence is low.
  if (independent === 1) return { level: 'low', note };
  const ratio = independent / total;
  return { level: ratio >= 0.75 ? 'high' : ratio >= 0.5 ? 'medium' : 'low', note };
}

function certaintyDrift(prov) {
  const first = prov.steps[0].assertion;
  const top = prov.steps.reduce((a, s) =>
    CERTAINTY_RANK[s.assertion.certainty.level] > CERTAINTY_RANK[a.assertion.certainty.level] ? s : a
  ).assertion;
  const level = top.certainty.level;
  const cue = (a) => (a.certainty.cue ? `"${a.certainty.cue}"` : 'a plain statement');
  if (CERTAINTY_RANK[level] > CERTAINTY_RANK[first.certainty.level]) {
    return { level, note: `Rose from ${cue(first)} in ${first.key} to ${cue(top)} in ${top.key}.`, rose: true };
  }
  return { level, note: `Stated with ${level} certainty (${cue(top)}).`, rose: false };
}

function verdict(evaluation, prov, drift) {
  const repeated =
    prov.derived.length && prov.origins.length === 1
      ? ` ${plural(prov.steps.length, 'issue')} state it, but ${prov.derived.length} repeat ${prov.origins[0]}.`
      : '';
  const rose = drift.rose ? ' Certainty grew along the way.' : '';
  switch (evaluation.status) {
    case 'contradicted':
      return `Contradicted. ${evaluation.note}`;
    case 'unverified':
      return `Not verified.${repeated}${rose} ${evaluation.note}`;
    case 'unsupported':
      return `Unsupported.${repeated}${rose} ${evaluation.note}`;
    default:
      return `Supported. ${evaluation.note}`;
  }
}

function assertionStep(step, issue, untested) {
  const { certainty } = step.assertion;
  const parts = [`Certainty: ${certainty.level}${certainty.cue ? ` ("${certainty.cue}")` : ''}.`];
  if (untested?.length) parts.push(`Also says: "${untested[0]}"`);
  return {
    id: step.key,
    kind: issue?.issueType ?? 'Issue',
    title: issue?.summary ?? '',
    role: step.role,
    cites: step.cites.length ? step.cites.join(', ') : undefined,
    quote: cleanForDisplay(step.assertion.text),
    note: parts.join(' '),
  };
}

function evidenceStep(ev, issue) {
  const quote =
    ev.failures.filter((f) => f !== issue?.summary).at(-1) ??
    ev.measurements[0]?.sentence ??
    ev.passes[0] ??
    ev.sentences[0] ??
    issue?.summary;
  return {
    id: ev.key,
    kind: issue?.issueType ?? 'Issue',
    title: issue?.summary ?? '',
    role: 'evidence',
    quote,
    note: ev.limitations.length ? `Limit: "${ev.limitations[0]}"` : 'Independent evidence.',
  };
}

export function auditIssues(issues, { scope = 'Selected project' } = {}) {
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const { assertions, evidence, untested, negated } = extract(issues);
  const idf = buildIdf([...assertions.map((a) => a.tokens), ...evidence.map((e) => e.tokens)]);
  const clusters = attachEvidence(clusterAssertions(assertions, byKey, idf), evidence, byKey, idf);
  const notable = clusters.filter(isNotable);

  const claims = notable.map((cluster) => {
    const prov = traceProvenance(cluster, byKey);
    const evaluation = evaluateEvidence(cluster);
    const drift = certaintyDrift(prov);

    // Show the strongest, latest wording of the claim.
    const headline = [...prov.steps]
      .reverse()
      .reduce((a, s) => (CERTAINTY_RANK[s.assertion.certainty.level] > CERTAINTY_RANK[a.assertion.certainty.level] ? s : a))
      .assertion;

    return {
      id: `claim-${headline.id}`,
      text: cleanForDisplay(headline.text),
      status: evaluation.status,
      verdict: verdict(evaluation, prov, drift),
      dimensions: {
        independence: independence(prov, cluster.evidence.length),
        empirical: { level: evaluation.level, note: evaluation.note },
        certainty: { level: drift.level, note: drift.note },
      },
      provenance: [
        ...prov.steps.map((s) => assertionStep(s, byKey[s.key], untested[s.key])),
        ...cluster.evidence.map((e) => evidenceStep(e, byKey[e.key])),
      ],
    };
  });

  claims.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.provenance.length - a.provenance.length);

  return {
    isMock: false,
    scope,
    claims,
    stats: {
      issues: issues.length,
      assertions: assertions.length,
      evidence: evidence.length,
      otherClaims: clusters.length - notable.length,
      negated,
    },
  };
}
