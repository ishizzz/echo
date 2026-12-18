// Renders an audit result. Shared by the mock demo and the live audit.
import React from 'react';
import { Box, Code, DynamicTable, Em, Heading, Inline, Lozenge, Stack, Strong, Text } from '@forge/react';
import { cardStyle, stepStyle } from './styles';
import { nextStep } from './nextStep';

const STATUS = {
  supported: { label: 'Supported', appearance: 'success' },
  unverified: { label: 'Not verified', appearance: 'moved' },
  unsupported: { label: 'Unsupported', appearance: 'new' },
  contradicted: { label: 'Contradicted', appearance: 'removed' },
  disputed: { label: 'Disputed', appearance: 'moved' },
};

const DIMENSIONS = [
  {
    key: 'independence',
    label: 'Source independence',
    question: 'Do the sources come from separate origins, or repeat one another?',
  },
  {
    key: 'empirical',
    label: 'Empirical support',
    question: 'Was the claim actually measured or tested?',
  },
  {
    key: 'certainty',
    label: 'Expressed certainty',
    question: 'How confident do the sources sound? High certainty is not evidence.',
  },
];

const LEVEL_APPEARANCE = {
  high: 'success',
  medium: 'inprogress',
  partial: 'moved',
  low: 'removed',
  contradicts: 'removed',
};

const ROLES = {
  origin: { label: 'Origin', appearance: 'new' },
  repeats: { label: 'Repeats', appearance: 'default' },
  strengthens: { label: 'Strengthens', appearance: 'moved' },
  evidence: { label: 'Independent evidence', appearance: 'success' },
  disputes: { label: 'Disputes', appearance: 'removed' },
};

const statusLozenge = (status, isBold = false) => (
  <Lozenge appearance={STATUS[status]?.appearance ?? 'default'} isBold={isBold}>
    {STATUS[status]?.label ?? status}
  </Lozenge>
);

// Certainty is neutral: sounding sure is neither good nor bad on its own.
const levelLozenge = (dimension, level) => (
  <Lozenge appearance={dimension === 'certainty' ? 'default' : LEVEL_APPEARANCE[level] ?? 'default'}>{level}</Lozenge>
);

const Summary = ({ claims }) => (
  <DynamicTable
    head={{
      cells: [
        { key: 'claim', content: 'Claim' },
        { key: 'status', content: 'Status' },
        ...DIMENSIONS.map((d) => ({ key: d.key, content: d.label })),
      ],
    }}
    rows={claims.map((c) => ({
      key: c.id,
      cells: [
        { key: 'claim', content: c.text },
        { key: 'status', content: statusLozenge(c.status) },
        ...DIMENSIONS.map((d) => ({ key: d.key, content: levelLozenge(d.key, c.dimensions[d.key].level) })),
      ],
    }))}
  />
);

// Who said it, in order: origin -> repeats/strengthens, then evidence and disputes.
const ProvenanceChain = ({ steps }) => (
  <Inline space="space.050" alignBlock="center" shouldWrap>
    {steps.map((s, i) => (
      <Inline key={`${s.id}-${s.role}`} space="space.050" alignBlock="center">
        {i > 0 && <Text>{s.role === 'evidence' || s.role === 'disputes' ? '·' : '→'}</Text>}
        <Code>{s.id}</Code>
        <Lozenge appearance={ROLES[s.role]?.appearance ?? 'default'}>{ROLES[s.role]?.label ?? s.role}</Lozenge>
      </Inline>
    ))}
  </Inline>
);

// Which extractor read this issue, when the audit used more than one kind.
const SOURCE = { ai: { label: 'AI', appearance: 'inprogress' }, rules: { label: 'Rules', appearance: 'default' } };

// Explicit links and key mentions are facts from Jira; everything else was inferred from wording.
const connectionText = (parts) =>
  parts
    ?.map((p) =>
      p.kind === 'link'
        ? `Jira link to ${p.keys.join(', ')}`
        : p.kind === 'mention'
          ? `Issue key mentioned: ${p.keys.join(', ')}`
          : 'Inferred from similar wording (no Jira link or key mention)'
    )
    .join(' · ');

const ProvenanceStep = ({ step, index, sourceOf }) => (
  <Box xcss={stepStyle}>
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{index + 1}.</Text>
        <Lozenge appearance={ROLES[step.role]?.appearance ?? 'default'}>{ROLES[step.role]?.label ?? step.role}</Lozenge>
        <Code>{step.id}</Code>
        {sourceOf && SOURCE[sourceOf(step.id)] && (
          <Lozenge appearance={SOURCE[sourceOf(step.id)].appearance}>{SOURCE[sourceOf(step.id)].label}</Lozenge>
        )}
        <Text>
          {step.kind}: {step.title}
        </Text>
      </Inline>
      <Text>
        <Em>&quot;{step.quote}&quot;</Em>
      </Text>
      <Text>
        {step.cites ? `Cites ${step.cites}. ` : ''}
        {step.note}
      </Text>
      {step.connection?.length ? (
        <Text>
          <Strong>Connection: </Strong>
          {connectionText(step.connection)}
        </Text>
      ) : null}
    </Stack>
  </Box>
);

const ClaimCard = ({ claim, sourceOf }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {statusLozenge(claim.status, true)}
        <Strong>{claim.text}</Strong>
      </Inline>
      <Text>
        <Strong>Why: </Strong>
        {claim.verdict}
      </Text>
      <Text>
        <Strong>Next step: </Strong>
        {nextStep(claim)}
      </Text>
      <ProvenanceChain steps={claim.provenance} />

      <Stack space="space.100">
        {DIMENSIONS.map((d) => (
          <Inline key={d.key} space="space.100" alignBlock="center" shouldWrap>
            <Strong>{d.label}</Strong>
            {levelLozenge(d.key, claim.dimensions[d.key].level)}
            <Text>{claim.dimensions[d.key].note}</Text>
          </Inline>
        ))}
      </Stack>

      <Heading size="small">Provenance</Heading>
      <Stack space="space.150">
        {claim.provenance.map((step, i) => (
          <ProvenanceStep key={`${step.id}-${step.role}`} step={step} index={i} sourceOf={sourceOf} />
        ))}
      </Stack>
    </Stack>
  </Box>
);

const AuditView = ({ audit, sourceOf }) => (
  <Stack space="space.300">
    <Summary claims={audit.claims} />

    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Heading size="small">How to read this</Heading>
        {DIMENSIONS.map((d) => (
          <Text key={d.key}>
            <Strong>{d.label}:</Strong> {d.question}
          </Text>
        ))}
      </Stack>
    </Box>

    {audit.claims.map((claim) => (
      <ClaimCard key={claim.id} claim={claim} sourceOf={sourceOf} />
    ))}

    <NotAudited title="Goals and requirements (not audited as facts)" items={audit.targets} />
    <NotAudited
      title="Negative statements (not audited)"
      items={audit.negated?.map((n) => ({ key: n.keys.join(', '), text: n.text }))}
    />
  </Stack>
);

// Statements Echo found but does not judge, listed so nothing is silently dropped.
const NotAudited = ({ title, items }) =>
  items?.length ? (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Heading size="small">{title}</Heading>
        {items.map((item, i) => (
          <Text key={`${item.key}-${i}`}>
            <Code>{item.key}</Code> {item.text}
          </Text>
        ))}
      </Stack>
    </Box>
  ) : null;

export default AuditView;
