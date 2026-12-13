// Renders an audit result. Shared by the mock demo and the live audit.
import React from 'react';
import { Box, Code, DynamicTable, Em, Heading, Inline, Lozenge, Stack, Strong, Text } from '@forge/react';
import { cardStyle, stepStyle } from './styles';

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

const ProvenanceStep = ({ step, index }) => (
  <Box xcss={stepStyle}>
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{index + 1}.</Text>
        <Lozenge appearance={ROLES[step.role]?.appearance ?? 'default'}>{ROLES[step.role]?.label ?? step.role}</Lozenge>
        <Code>{step.id}</Code>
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
    </Stack>
  </Box>
);

const ClaimCard = ({ claim }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {statusLozenge(claim.status, true)}
        <Strong>{claim.text}</Strong>
      </Inline>
      <Text>{claim.verdict}</Text>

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
          <ProvenanceStep key={step.id} step={step} index={i} />
        ))}
      </Stack>
    </Stack>
  </Box>
);

const AuditView = ({ audit }) => (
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
      <ClaimCard key={claim.id} claim={claim} />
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
