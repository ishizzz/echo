// The audit experience: overview, a compact findings list, and one selected finding in detail.
// Everything shown comes from the server's display model (src/view/model.js).
import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Code,
  Em,
  EmptyState,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Pressable,
  SectionMessage,
  Stack,
  Strong,
  Text,
  TextArea,
} from '@forge/react';
import IssueKey from './IssueKey';
import {
  barClaimed,
  barMeasured,
  barTrack,
  detailStyle,
  itemSelectedStyle,
  itemStyle,
  listStyle,
  neutralBoxStyle,
  tileStyle,
} from './styles';

const STATUS_APPEARANCE = { contradicted: 'removed', disputed: 'moved', unsupported: 'default', unverified: 'moved', supported: 'success' };
const ROLE = { origin: 'Earliest grouped claim', repeats: 'Restates', strengthens: 'Stronger', disputes: 'Disputes', evidence: 'Test evidence' };
const MODE = {
  rules: { label: 'Rule-based', appearance: 'default' },
  'live-ai': { label: 'Live AI result', appearance: 'inprogress' },
  'recorded-ai': { label: 'Recorded AI result · not a live run', appearance: 'moved' },
};
const ENGINE_LABEL = { 'engine-v2': 'engine v2 (project-wide evidence, strict qualification)' };
const FILTERS = [
  ['attention', 'Needs attention', (f) => f.status !== 'supported'],
  ['supported', 'Supported', (f) => f.status === 'supported'],
  ['all', 'All', () => true],
];

// What this audit covered, said plainly: completed processing is not exhaustive claim discovery.
function coverageText(res, view) {
  const when = res.auditedAt ?? res.generatedAt;
  const at = when && res.mode !== 'recorded-ai' ? ` ${res.mode === 'live-ai' ? 'AI result generated' : 'Audited'} ${new Date(when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
  const read =
    res.mode === 'rules'
      ? 'rule-based extraction, which may miss claims'
      : res.coverage
        ? `${res.coverage.ai.length} of ${res.coverage.total} read by AI${res.coverage.fallback.length ? `, ${res.coverage.fallback.length} by rules` : ''}; extraction may still miss claims`
        : 'extraction may miss claims';
  return `${view.overview.issues} issues · ${read}. Verdicts cover each claim, not release safety.${at}`;
}

const status = (f, bold = false) => (
  <Lozenge appearance={STATUS_APPEARANCE[f.status] ?? 'default'} isBold={bold}>
    {f.label}
  </Lozenge>
);

const Tile = ({ value, label }) => (
  <Box xcss={tileStyle}>
    <Stack space="space.050">
      <Heading size="large">{String(value)}</Heading>
      <Text>{label}</Text>
    </Stack>
  </Box>
);

// Secondary text: smaller and subtler, so the verdict and the action stand out.
const Subtle = ({ children }) => (
  <Text size="small" color="color.text.subtle">
    {children}
  </Text>
);

// A collapsed section: a subtle toggle that names what it hides.
const More = ({ label, children, resetKey }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [resetKey]);
  return (
    <Stack space="space.100">
      <Inline>
        <Button appearance="subtle" spacing="compact" onClick={() => setOpen(!open)}>
          {`${open ? 'Hide' : 'Show'} ${label}`}
        </Button>
      </Inline>
      {open && children}
    </Stack>
  );
};

const Comparison = ({ c }) => {
  const max = Math.max(c.claimed.value, c.measured.value) || 1;
  const tone = c.insufficient ? 'insufficient' : c.reading.includes('outside') ? 'contradicted' : 'supported';
  const bound = c.claimed.bound === 'max' ? 'at most ' : c.claimed.bound === 'min' ? 'at least ' : '';
  return (
    <Stack space="space.050">
      <Subtle>
        Claimed: {bound}
        {c.claimed.value.toLocaleString('en-US')} {c.unit}
      </Subtle>
      <Box xcss={barTrack}>
        <Box xcss={barClaimed(c.claimed.value / max)} />
      </Box>
      <Subtle>
        Measured in {c.measured.key}: {c.measured.value.toLocaleString('en-US')} {c.unit}
      </Subtle>
      <Box xcss={barTrack}>
        <Box xcss={barMeasured[tone](c.measured.value / max)} />
      </Box>
    </Stack>
  );
};

const relationText = (relations) =>
  relations
    .map((r) => (r.kind === 'link' ? `Jira link to ${r.keys.join(', ')}` : r.kind === 'mention' ? `cites ${r.keys.join(', ')}` : 'similar wording only'))
    .join(' · ');

// What to do next, with the Jira issue to act in and a copyable draft. Echo never creates issues itself.
const NextStep = ({ f, linkable }) => (
  <Box xcss={neutralBoxStyle}>
    <Stack space="space.100">
      <Text>
        <Strong>Next step: </Strong>
        {f.nextStep}
      </Text>
      {f.task && (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {f.task.target && <IssueKey issueKey={f.task.target} linkable={linkable} asButton />}
          </Inline>
          <More label="draft validation task" resetKey={f.id}>
            <Subtle>A draft to copy into a new Jira issue. Echo has not created anything.</Subtle>
            <TextArea isReadOnly resize="vertical" minimumRows={6} value={`${f.task.summary}\n\n${f.task.description}`} />
          </More>
        </Stack>
      )}
    </Stack>
  </Box>
);

// Evidence: what decides the verdict first, then earlier or partial results. Quotes and reasons on demand.
const Evidence = ({ f, linkable }) => {
  const evidence = f.graph.filter((n) => n.role === 'evidence');
  const deciding = evidence.filter((n) => n.measurementBasis === 'exact');
  const other = evidence.filter((n) => n.measurementBasis !== 'exact');
  const row = (n) => (
    <Inline key={`e-${n.key}`} space="space.100" alignBlock="center" shouldWrap>
      <IssueKey issueKey={n.key} linkable={linkable} />
      <Text>{n.title}</Text>
      {n.value && <Text weight="medium">{n.value}</Text>}
    </Inline>
  );
  return (
    <Stack space="space.150">
      <Heading size="xsmall">Evidence</Heading>
      {deciding.length > 0 && (
        <Stack space="space.075">
          <Subtle>{f.status === 'contradicted' ? 'Against the claim' : 'Decides the verdict'}</Subtle>
          {deciding.map(row)}
          {deciding.filter((n) => n.limitation).map((n) => (
            <Text key={`l-${n.key}`}>Limit stated in {n.key}: &quot;{n.limitation}&quot;</Text>
          ))}
        </Stack>
      )}
      {other.length > 0 && (
        <Stack space="space.075">
          <Subtle>{deciding.length ? 'Earlier or partial evidence (context, not deciding)' : 'Related, not deciding'}</Subtle>
          {other.map(row)}
        </Stack>
      )}
      {!evidence.length && <Text>No test or measurement found for this claim.</Text>}
      {evidence.length > 0 && (
        <More label="exact quotes and reasons" resetKey={f.id}>
          {evidence.map((n) => (
            <Stack key={`q-${n.key}`} space="space.025">
              <Inline space="space.100" alignBlock="center">
                <IssueKey issueKey={n.key} linkable={linkable} />
                {n.quote ? (
                  <Text>
                    <Em>&quot;{n.quote}&quot;</Em>
                  </Text>
                ) : (
                  <Text>No statement in it qualified.</Text>
                )}
              </Inline>
              {n.reasonText && <Subtle>Why it counts: {n.reasonText}</Subtle>}
              {n.otherNote && <Subtle>Other note: &quot;{n.otherNote}&quot;</Subtle>}
              {n.relations.length > 0 && <Subtle>{relationText(n.relations)}</Subtle>}
            </Stack>
          ))}
        </More>
      )}
    </Stack>
  );
};

// How the claim spread: an ordered sequence, one line per issue, with its certainty.
const Spread = ({ f, linkable }) => {
  const stating = f.graph.filter((n) => ['origin', 'repeats', 'strengthens'].includes(n.role));
  const against = f.graph.filter((n) => n.role === 'disputes');
  const line = (n, i) => (
    <Inline key={`s-${n.key}-${n.role}`} space="space.100" alignBlock="center" shouldWrap>
      <Text color="color.text.subtle">{i === null ? '–' : `${i + 1}.`}</Text>
      <IssueKey issueKey={n.key} linkable={linkable} />
      <Text>{n.title}</Text>
      <Lozenge appearance={n.role === 'disputes' ? 'removed' : n.role === 'strengthens' ? 'moved' : 'default'}>{ROLE[n.role] ?? n.role}</Lozenge>
      {n.certainty && <Subtle>certainty {n.certainty.level}</Subtle>}
    </Inline>
  );
  return (
    <Stack space="space.150">
      <Heading size="xsmall">How the claim spread</Heading>
      <Stack space="space.075">{stating.map((n, i) => line(n, i))}</Stack>
      {against.length > 0 && (
        <Stack space="space.075">
          <Subtle>Disputed by</Subtle>
          {against.map((n) => line(n, null))}
        </Stack>
      )}
      <Subtle>In order of creation. Issues are grouped by similar wording unless linked or cited, so the order does not prove who copied whom.</Subtle>
      <More label="quotes and links" resetKey={f.id}>
        {[...stating, ...against].map((n) => (
          <Stack key={`d-${n.key}-${n.role}`} space="space.025">
            <Inline space="space.100" alignBlock="center">
              <IssueKey issueKey={n.key} linkable={linkable} />
              <Text>
                <Em>&quot;{n.quote}&quot;</Em>
              </Text>
            </Inline>
            <Subtle>
              {[n.certainty?.cue && `wording: "${n.certainty.cue}"`, n.relations.length ? relationText(n.relations) : 'no link or reference', n.source && (n.source === 'ai' ? 'read by AI' : 'read by rules')]
                .filter(Boolean)
                .join(' · ')}
            </Subtle>
          </Stack>
        ))}
      </More>
    </Stack>
  );
};

// Rejected candidates, collapsed by default.
const Considered = ({ f, linkable }) =>
  f.considered.length > 0 && (
    <More label={`considered, not counted (${f.considered.length})`} resetKey={f.id}>
      {f.considered.map((c, i) => (
        <Stack key={`c${i}`} space="space.025">
          <Inline space="space.100" alignBlock="center">
            <IssueKey issueKey={c.key} linkable={linkable} />
            <Text>
              <Em>&quot;{c.statement}&quot;</Em>
            </Text>
          </Inline>
          <Subtle>Not counted: {c.reasonText ?? c.reason}.</Subtle>
        </Stack>
      ))}
    </More>
  );

// Verdict, claim, why, how far off, what to do — then the supporting detail.
const Detail = ({ f, linkable }) => (
  <Stack space="space.300">
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {status(f, true)}
        {f.gap && <Lozenge appearance="moved">Confident, unproven</Lozenge>}
        {f.confidence.escalated && <Subtle>wording grew more certain as it was restated</Subtle>}
      </Inline>
      <Heading size="small">{f.text}</Heading>
      <Text>{f.comparison?.reading ?? f.evidence.note}</Text>
      {f.comparison && <Comparison c={f.comparison} />}
    </Stack>
    <NextStep f={f} linkable={linkable} />
    <Evidence f={f} linkable={linkable} />
    <Spread f={f} linkable={linkable} />
    <Considered f={f} linkable={linkable} />
  </Stack>
);

const AuditDetails = ({ res, onClose }) => (
  <Modal onClose={onClose} width="large">
    <ModalHeader>
      <ModalTitle>Audit details</ModalTitle>
    </ModalHeader>
    <ModalBody>
      <Stack space="space.150">
        <Text>
          <Strong>Result type:</Strong> {MODE[res.mode]?.label ?? res.mode}
        </Text>
        {res.model && (
          <Text>
            <Strong>Model and pipeline:</Strong> {res.model} · {res.pipeline}
          </Text>
        )}
        {res.recordedOn && (
          <Text>
            <Strong>Recorded:</Strong> {res.recordedOn}. Replayed from saved output; no model was called.
          </Text>
        )}
        {res.generatedAt && (
          <Text>
            <Strong>Generated:</Strong> {new Date(res.generatedAt).toLocaleString()}
          </Text>
        )}
        {res.coverage && (
          <Text>
            <Strong>AI coverage:</Strong> {res.coverage.ai.length} of {res.coverage.total} issues read by AI
            {res.coverage.fallback.length ? `; ${res.coverage.fallback.length} by rules` : ''}.
          </Text>
        )}
        {res.coverage?.fallback.map((x) => (
          <Text key={x.key}>
            <Code>{x.key}</Code> {x.reason}
          </Text>
        ))}
        <Text>
          <Strong>Verdict engine:</Strong> {ENGINE_LABEL[res.audit.engine] ?? 'engine v1'}. Verdicts, explanations and next steps come from Echo&apos;s rules, never from a
          model.
        </Text>
        {res.view.targets.length > 0 && <Heading size="xsmall">Goals and requirements (not audited as facts)</Heading>}
        {res.view.targets.map((t, i) => (
          <Text key={`t${i}`}>
            <Code>{t.key}</Code> {t.text}
          </Text>
        ))}
        {res.view.negated.length > 0 && <Heading size="xsmall">Negative statements (listed, not audited)</Heading>}
        {res.view.negated.map((n, i) => (
          <Text key={`n${i}`}>
            <Code>{n.keys.join(', ')}</Code> {n.text}
          </Text>
        ))}
      </Stack>
    </ModalBody>
    <ModalFooter>
      <Button onClick={onClose}>Close</Button>
    </ModalFooter>
  </Modal>
);

// onReaudit: run the same audit again on current Jira data (live audits only). onShowRules: switch back from an
// AI-enhanced result to the rule-based one.
const AuditScreen = ({ res, onReaudit = null, reauditing = false, onShowRules = null }) => {
  const { view } = res;
  const [filter, setFilter] = useState(view.overview.attention ? 'attention' : 'all');
  const shown = view.findings.filter(FILTERS.find(([k]) => k === filter)[2]);
  const [selected, setSelected] = useState(shown[0]?.id ?? null);
  const [open, setOpen] = useState(false);
  // After a re-audit the selected claim stays open, even if its verdict moved it out of the current filter
  // (for example Not verified to Supported): the filter widens to All so it also stays visible in the list.
  const current = view.findings.find((f) => f.id === selected) ?? shown[0];
  useEffect(() => {
    if (current && !shown.some((f) => f.id === current.id)) setFilter('all');
  }, [view]);
  const mode = MODE[res.mode] ?? MODE.rules;
  const partial = res.coverage && !res.coverage.complete;

  const choose = (k) => {
    setFilter(k);
    const next = view.findings.filter(FILTERS.find(([key]) => key === k)[2]);
    setSelected(next[0]?.id ?? null);
  };

  return (
    <Stack space="space.250">
      <Inline space="space.150" alignBlock="center" shouldWrap spread="space-between">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="medium">{res.audit.scope}</Heading>
          <Lozenge appearance={mode.appearance} isBold>
            {mode.label}
          </Lozenge>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {onShowRules && (
            <Button appearance="subtle" onClick={onShowRules}>
              Show rule-based result
            </Button>
          )}
          {onReaudit && (
            <LoadingButton appearance="default" isLoading={reauditing} onClick={onReaudit}>
              {res.mode === 'live-ai' ? 'Re-audit with rules' : 'Re-audit'}
            </LoadingButton>
          )}
          <Button appearance="subtle" onClick={() => setOpen(true)}>
            Audit details
          </Button>
        </Inline>
      </Inline>
      <Text size="small" color="color.text.subtle">
        {coverageText(res, view)}
      </Text>
      {res.mode === 'live-ai' && (
        <Text size="small" color="color.text.subtle">
          This AI result is as of the time above. Re-audit refreshes the rule-based result; use Refresh in the AI panel to update this one.
        </Text>
      )}
      {res.mode === 'recorded-ai' && (
        <SectionMessage appearance="information">
          <Text>
            Synthetic sample issues (keys do not open in Jira). Claims were extracted by Claude Sonnet on {res.recordedOn} and replayed; verdicts are recomputed now. No model is
            called.
          </Text>
        </SectionMessage>
      )}
      {partial && (
        <SectionMessage appearance="warning" title={`Partial AI coverage: ${res.coverage.ai.length} of ${res.coverage.total} issues`}>
          <Text>
            {res.coverage.fallback.length} issues were read by the rule-based extractor instead{res.truncated ? ', and the issue limit was reached' : ''}. This is not a complete AI
            audit. See Audit details for each issue and why.
          </Text>
        </SectionMessage>
      )}
      {res.truncated && !partial && (
        <SectionMessage appearance="warning" title="Issue limit reached">
          <Text>Only the first {view.overview.issues} issues were analyzed.</Text>
        </SectionMessage>
      )}

      <Inline space="space.150" shouldWrap>
        <Tile value={view.overview.issues} label="Issues analyzed" />
        <Tile value={view.overview.claims} label="Claims found" />
        <Tile value={view.overview.confidentUnproven} label="Confident but unproven" />
        <Tile value={view.overview.attention} label="Need attention" />
        <Tile value={view.overview.supported} label="Supported" />
      </Inline>

      {!view.findings.length ? (
        <EmptyState
          header={view.overview.issues ? 'No claims found' : 'This project has no issues'}
          description={
            view.overview.issues
              ? 'Echo looks for definite statements in issue summaries and descriptions, such as capacity or latency figures and "tested" or "verified" claims. None were found here. Try a project with design, release or test notes, or open Explore demo.'
              : 'There is nothing to audit yet. Choose another project, or open Explore demo to see Echo on a sample release.'
          }
        />
      ) : (
        <Stack space="space.150">
          <Inline space="space.100" shouldWrap>
            {FILTERS.map(([k, label, test]) => (
              <Button key={k} appearance={filter === k ? 'primary' : 'subtle'} onClick={() => choose(k)}>
                {`${label} (${view.findings.filter(test).length})`}
              </Button>
            ))}
          </Inline>
          <Inline space="space.200" shouldWrap alignBlock="start">
            <Box xcss={listStyle}>
              <Stack space="space.050">
                {shown.length === 0 && <Text>Nothing here.</Text>}
                {shown.map((f) => (
                  <Pressable key={f.id} xcss={current?.id === f.id ? itemSelectedStyle : itemStyle} onClick={() => setSelected(f.id)}>
                    <Stack space="space.050">
                      <Inline space="space.075" alignBlock="center" shouldWrap>
                        {status(f)}
                        {f.gap && <Lozenge appearance="moved">Confident, unproven</Lozenge>}
                      </Inline>
                      <Text>{f.text}</Text>
                    </Stack>
                  </Pressable>
                ))}
              </Stack>
            </Box>
            {current && (
              <Box xcss={detailStyle}>
                <Detail f={current} linkable={view.linkable !== false} />
              </Box>
            )}
          </Inline>
        </Stack>
      )}
      <ModalTransition>{open && <AuditDetails res={res} onClose={() => setOpen(false)} />}</ModalTransition>
    </Stack>
  );
};

export default AuditScreen;
