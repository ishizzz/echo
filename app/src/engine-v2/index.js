// Engine v2: the v1 audit with evidence found project-wide, then qualified statement by statement.
// Same output shape as v1, plus `basis` (the exact evidence behind each verdict) and audited negative claims.
import { extract } from './extract.js';
import { buildIdf, clusterAssertions } from '../engine/match.js';
import { traceProvenance } from '../engine/provenance.js';
import { CERTAINTY_RANK, cleanForDisplay } from '../engine/text.js';
import { retrieve } from './retrieve.js';
import { claimProfile, denoms, qualify } from './qualify.js';
import { evaluateEvidence } from './evidence.js';

export const ENGINE_VERSION = 'engine-v2';

const STATUS_ORDER = { contradicted: 0, disputed: 1, unverified: 2, unsupported: 3, supported: 4 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isAffirmed = (a) => a.polarity !== 'negated';
// Structured claims as returned to callers: everything except the internal token sets.
const plain = ({ tokens: _tokens, key: _key, profile: _profile, ...claim }) => claim;

// Sources: who states it, who disputes it, and what independent evidence exists. Disputes are not verification.
function independence(prov, evidenceCount, disputeCount) {
  const stating = prov.steps.length;
  const parts = [`Stated in ${plural(stating, 'issue')}`];
  if (prov.derived.length) parts[0] += ` (${prov.origins.length} original, ${prov.derived.length} restating)`;
  if (disputeCount) parts.push(`disputed by ${plural(disputeCount, 'issue')}`);
  parts.push(evidenceCount ? `independent evidence in ${plural(evidenceCount, 'issue')}` : 'no independent evidence');
  const note = `${parts.join('; ')}.`;
  const independent = prov.origins.length + evidenceCount;
  const level = evidenceCount === 0 ? 'low' : independent / (stating + evidenceCount) >= 0.75 ? 'high' : independent / (stating + evidenceCount) >= 0.5 ? 'medium' : 'low';
  return { level, note };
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

// The evidence step quotes the statement that decided the verdict, or the first qualified one.
function evidenceStep(key, issue, basis, qualified, limitations, claim) {
  const own = basis.filter((b) => b.key === key);
  const used = own.find((b) => b.decides) ?? own[0] ?? qualified.find((q) => q.statement.key === key);
  const quote = used?.statement?.text ?? used?.statement ?? issue?.summary;
  // Only a limitation about the claim (same unit, or a shared subject word and no other unit) is shown as a limit.
  const limit = limitations.find((l) =>
    l.quantities.some((q) => claim.units.includes(q.unit)) ||
    (!l.quantities.length && [...l.profile.subject].some((t) => claim.subject.has(t)) && !denoms(l.text).some((d) => claim.denoms.length && !claim.denoms.includes(d)))
  );
  return {
    id: key,
    kind: issue?.issueType ?? 'Issue',
    title: issue?.summary ?? '',
    role: 'evidence',
    quote,
    note: limit ? `Limit: "${limit.text}"` : 'Independent evidence.',
    reason: used?.reason ?? null,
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
  const clusters = clusterAssertions(assertions, byKey, idf);

  const claims = [];
  const negated = [];
  for (const cluster of clusters) {
    const affirmed = cluster.assertions.filter(isAffirmed);
    const opposite = cluster.assertions.filter((a) => !isAffirmed(a));
    const members = cluster.assertions.map((a) => a.id);
    // A claim made only in the negative ("does not store X") is audited too, but needs evidence that tests it.
    const negativeOnly = !affirmed.length;
    const stated = negativeOnly ? opposite : affirmed;
    const profile = claimProfile(stated);
    const results = retrieve(stated, evidence, byKey, idf).map((c) => ({ ...c, ...qualify(profile, c) }));
    const direct = results.filter((r) => r.ok);
    // A failure or retry from the same test run as a qualified measurement (same issue, same test subject)
    // is about the claim too: "3 runs @ 5,000 users" and "run 2 timed out" come from one load test
    // (same issue, and two shared subject words, or one plus the same stated scope).
    const sameRun = results.filter(
      (r) =>
        !r.ok &&
        ['fail', 'recovered'].includes(r.statement.outcome) &&
        direct.some((q) => {
          if (q.use !== 'measurement' || q.statement.key !== r.statement.key) return false;
          const shared = [...r.statement.profile.subject].filter((t) => q.statement.profile.subject.has(t)).length;
          const sameScope = q.statement.profile.scopes.length > 0 && q.statement.profile.scopes.some((x) => r.statement.profile.scopes.includes(x));
          return shared >= 2 || (shared >= 1 && sameScope);
        })
    );
    const qualified = [...direct, ...sameRun.map((r) => ({ ...r, ok: true, use: 'outcome', reason: 'from the same test run as the measurement used' }))];
    const rejected = results.filter((r) => !r.ok && !sameRun.includes(r) && r.signals.length > 1);
    // Issues shown as evidence: qualified ones, plus related tests in another scope (they make it unverified).
    const evidenceKeys = [...new Set([...qualified, ...rejected.filter((r) => r.outOfScope)].map((q) => q.statement.key))];
    const claimCluster = { assertions: stated, evidence: evidenceKeys.map((k) => evidence.find((e) => e.key === k)) };
    const prov = traceProvenance(claimCluster, byKey);
    const dispute = negativeOnly ? null : disputeOf(opposite);
    const evaluation =
      !qualified.length && dispute
        ? { status: 'disputed', level: 'low', note: dispute.note, basis: [] }
        : evaluateEvidence({ assertions: stated, qualified, rejected });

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
      negative: negativeOnly,
      disputedBy: dispute?.keys ?? [],
      dimensions: {
        independence: independence(prov, evidenceKeys.length, dispute?.keys.length ?? 0),
        empirical: { level: evaluation.level, note: evaluation.note },
        certainty: { level: drift.level, note: drift.note },
      },
      provenance: [
        ...prov.steps.map((s) => assertionStep(s, byKey[s.key], untested[s.key])),
        ...(negativeOnly ? [] : opposite.map((a) => disputeStep(a, byKey[a.key]))),
        ...claimCluster.evidence.map((e) => evidenceStep(e.key, byKey[e.key], evaluation.basis, qualified, e.limitations, profile)),
      ],
      // The exact statements behind the verdict, their issues and why each qualified.
      basis: evaluation.basis,
      considered: rejected.slice(0, 3).map((r) => ({ key: r.statement.key, statement: r.statement.text, reason: r.reason })),
    });
  }

  claims.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.provenance.length - a.provenance.length);

  return {
    isMock: false,
    engine: ENGINE_VERSION,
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
