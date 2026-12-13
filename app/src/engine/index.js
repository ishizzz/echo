// Runs the full audit over normalized issues. Output matches the mock audit shape, so the same UI renders it.
import { extract } from './extract.js';
import { attachEvidence, buildIdf, clusterAssertions } from './match.js';
import { traceProvenance } from './provenance.js';
import { evaluateEvidence } from './evidence.js';
import { CERTAINTY_RANK, cleanForDisplay } from './text.js';

const STATUS_ORDER = { contradicted: 0, disputed: 1, unverified: 2, unsupported: 3, supported: 4 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isAffirmed = (a) => a.polarity !== 'negated';
// Structured claims as returned to callers: everything except the internal token sets.
const plain = ({ tokens: _tokens, key: _key, profile: _profile, ...claim }) => claim;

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

// Issues that state the opposite disagree with the claim. That is a dispute between people,
// not an empirical contradiction: only evidence can contradict.
function disputeOf(negated) {
  if (!negated.length) return null;
  const keys = [...new Set(negated.map((a) => a.key))];
  return { keys, note: `${keys.join(', ')} ${keys.length === 1 ? 'says' : 'say'} otherwise: "${cleanForDisplay(negated[0].text)}"` };
}

function verdict(evaluation, prov, drift, dispute) {
  const disputed = dispute && evaluation.status !== 'disputed' ? ` Also disputed: ${dispute.note}` : '';
  return baseVerdict(evaluation, prov, drift) + disputed;
}

function baseVerdict(evaluation, prov, drift) {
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
    case 'disputed':
      return `Disputed, no evidence either way.${repeated} ${evaluation.note}`;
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

function disputeStep(a, issue) {
  return {
    id: a.key,
    kind: issue?.issueType ?? 'Issue',
    title: issue?.summary ?? '',
    role: 'disputes',
    quote: cleanForDisplay(a.text),
    note: 'States the opposite.',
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

/**
 * Audits normalized Jira issues.
 * options.extractor: issue -> Claim[] (see claim.js). Defaults to the rule-based extractor.
 * options.includeStatements: also return every structured claim, e.g. for evaluation.
 */
export function auditIssues(issues, { scope = 'Selected project', extractor, includeStatements = false } = {}) {
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const { statements, assertions, evidence, targets, untested, invalid } = extract(issues, extractor);
  const idf = buildIdf([...assertions.map((a) => a.tokens), ...evidence.map((e) => e.tokens)]);
  const clusters = attachEvidence(clusterAssertions(assertions, byKey, idf), evidence, byKey, idf);

  const claims = [];
  const negated = [];
  for (const cluster of clusters) {
    const affirmed = cluster.assertions.filter(isAffirmed);
    const opposite = cluster.assertions.filter((a) => !isAffirmed(a));
    const members = cluster.assertions.map((a) => a.id);
    // Only negative statements ("does not support X"): kept and listed, but not audited as a claim.
    if (!affirmed.length) {
      negated.push({ members, keys: [...new Set(opposite.map((a) => a.key))], text: cleanForDisplay(opposite[0].text) });
      continue;
    }

    const claimCluster = { assertions: affirmed, evidence: cluster.evidence };
    const prov = traceProvenance(claimCluster, byKey);
    const dispute = disputeOf(opposite);
    const evaluation =
      !cluster.evidence.length && dispute
        ? { status: 'disputed', level: 'low', note: dispute.note }
        : evaluateEvidence(claimCluster, byKey);
    const drift = certaintyDrift(prov);

    // Show the strongest, latest wording of the claim.
    const headline = [...prov.steps]
      .reverse()
      .reduce((a, s) => (CERTAINTY_RANK[s.assertion.certainty.level] > CERTAINTY_RANK[a.assertion.certainty.level] ? s : a))
      .assertion;

    claims.push({
      id: `claim-${headline.id}`,
      text: cleanForDisplay(headline.text),
      status: evaluation.status,
      verdict: verdict(evaluation, prov, drift, dispute),
      members,
      disputedBy: dispute?.keys ?? [],
      dimensions: {
        independence: independence(prov, cluster.evidence.length),
        empirical: { level: evaluation.level, note: evaluation.note },
        certainty: { level: drift.level, note: drift.note },
      },
      provenance: [
        ...prov.steps.map((s) => assertionStep(s, byKey[s.key], untested[s.key])),
        ...opposite.map((a) => disputeStep(a, byKey[a.key])),
        ...cluster.evidence.map((e) => evidenceStep(e, byKey[e.key])),
      ],
    });
  }

  claims.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.provenance.length - a.provenance.length);

  return {
    isMock: false,
    scope,
    claims,
    // Not audited, but shown so nothing is silently dropped.
    targets: targets.map((t) => ({ key: t.issueKey, text: cleanForDisplay(t.text) })),
    negated,
    ...(includeStatements ? { statements: statements.map(plain) } : {}),
    stats: {
      issues: issues.length,
      assertions: assertions.length,
      evidence: evidence.length,
      targets: targets.length,
      negated: assertions.length - assertions.filter(isAffirmed).length,
      noEvidence: claims.filter((c) => c.status === 'unsupported' || c.status === 'disputed').length,
      invalid,
      // How many statements each extraction method produced, e.g. { rules: 12 } or { 'forge-llm:claude-sonnet-5-5': 11, rules: 1 }.
      extractors: Object.fromEntries(Map.groupBy(statements, (c) => c.extractor).entries().map(([k, v]) => [k, v.length])),
    },
  };
}
