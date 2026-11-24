import React, { useState } from 'react';
import ForgeReconciler, {
  Box,
  Code,
  DynamicTable,
  Em,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS = {
  supported: { label: 'Supported', appearance: 'success' },
  unverified: { label: 'Not verified', appearance: 'moved' },
  contradicted: { label: 'Contradicted', appearance: 'removed' },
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
};

const cardStyle = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
});

const stepStyle = xcss({
  paddingInlineStart: 'space.150',
  borderInlineStartColor: 'color.border.bold',
  borderInlineStartStyle: 'solid',
  borderInlineStartWidth: 'border.width.outline',
});

// Certainty is neutral: sounding sure is neither good nor bad on its own.
const levelLozenge = (dimension, level) => (
  <Lozenge appearance={dimension === 'certainty' ? 'default' : LEVEL_APPEARANCE[level]}>
    {level}
  </Lozenge>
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
        {
          key: 'status',
          content: <Lozenge appearance={STATUS[c.status].appearance}>{STATUS[c.status].label}</Lozenge>,
        },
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
        <Lozenge appearance={ROLES[step.role].appearance}>{ROLES[step.role].label}</Lozenge>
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
        <Lozenge appearance={STATUS[claim.status].appearance} isBold>
          {STATUS[claim.status].label}
        </Lozenge>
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

const App = () => {
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const runAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      setAudit(await invoke('runAudit'));
    } catch (e) {
      setError(e.message || 'Audit failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Heading size="large">Echo</Heading>
          <Lozenge appearance="moved" isBold>
            Mock data
          </Lozenge>
        </Inline>
        <Text>Detect when repeated assumptions are mistaken for verified facts.</Text>
      </Stack>

      <SectionMessage appearance="warning" title="Mock data">
        <Text>
          This audit uses a built-in sample dataset. It does not read your Jira issues. All MOCK- identifiers
          are fictional.
        </Text>
      </SectionMessage>

      <Inline space="space.200" alignBlock="center">
        <LoadingButton appearance="primary" isLoading={loading} onClick={runAudit}>
          {audit ? 'Run audit again' : 'Run audit'}
        </LoadingButton>
        {audit && !loading && (
          <Text>
            Audit complete: {audit.claims.length} claims analyzed in {audit.scope}.
          </Text>
        )}
      </Inline>

      {error && (
        <SectionMessage appearance="error" title="Audit failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {audit && (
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
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
