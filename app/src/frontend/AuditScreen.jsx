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
  calloutStyle,
  detailStyle,
  itemSelectedStyle,
  itemStyle,
  listStyle,
  neutralBoxStyle,
  nodeExplicitStyle,
  nodeInferredStyle,
  segOff,
  segOn,
  tileStyle,
} from './styles';

const STATUS_APPEARANCE = { contradicted: 'removed', disputed: 'moved', unsupported: 'default', unverified: 'moved', supported: 'success' };
const ROLE = { origin: 'Original source', repeats: 'Restates', strengthens: 'Restates, stronger wording', disputes: 'Disputes', evidence: 'Test evidence' };
const EVIDENCE_LEVEL = { high: ['supported', 3, 'Measured'], medium: ['partial', 2, 'Partly measured'], partial: ['partial', 2, 'Partial'], low: ['low', 0, 'None found'], contradicts: ['contradicts', 3, 'Against the claim'] };
const CONFIDENCE = { low: 1, medium: 2, high: 3 };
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
      ? 'claims were found by the rule-based extractor, which recognizes common claim wording and may miss some'
      : res.coverage
        ? `${res.coverage.ai.length} of ${res.coverage.total} issues were read by AI${res.coverage.fallback.length ? `, ${res.coverage.fallback.length} by rules` : ''}; extraction can still miss claims`
        : 'extraction can miss claims';
  return `${view.overview.issues} issues read; ${read}. Verdicts weigh each claim against evidence in these issues; they do not judge whether the release is safe.${at}`;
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

const Meter = ({ on, of = 3, tone }) => (
  <Inline space="space.050" alignBlock="center">
    {Array.from({ length: of }, (_, i) => (
      <Box key={i} xcss={i < on ? segOn[tone] : segOff} />
    ))}
  </Inline>
);

// Echo's core signal: how sure the wording sounds next to what was actually measured.
const ConfidenceGap = ({ f }) => {
  const [tone, on, label] = EVIDENCE_LEVEL[f.evidence.level] ?? EVIDENCE_LEVEL.low;
  const evidenceOn = f.status === 'disputed' ? 0 : on;
  return (
    <Stack space="space.100">
      <Inline space="space.200" alignBlock="center" shouldWrap>
        <Text>
          <Strong>Expressed confidence</Strong>
        </Text>
        <Meter on={CONFIDENCE[f.confidence.level] ?? 2} tone="confidence" />
        <Text>
          {f.confidence.level}
          {f.confidence.cue ? ` ("${f.confidence.cue}")` : ''}
          {f.confidence.escalated ? ' · wording grew stronger as it was restated' : ''}
        </Text>
      </Inline>
      <Inline space="space.200" alignBlock="center" shouldWrap>
        <Text>
          <Strong>Evidence</Strong>
        </Text>
        <Meter on={evidenceOn} tone={tone} />
        <Text>{f.status === 'disputed' ? 'None either way; disputed' : label}</Text>
      </Inline>
      {f.gap && (
        <Box xcss={calloutStyle}>
          <Text>
            <Strong>Confidence outruns evidence.</Strong> This is stated
            {f.confidence.escalated ? ' with growing certainty' : ' with certainty'}, but{' '}
            {f.status === 'contradicted' ? 'the evidence goes against it.' : f.status === 'unverified' ? 'the evidence only partly covers it.' : 'nothing measures it.'}
          </Text>
        </Box>
      )}
    </Stack>
  );
};

const Comparison = ({ c }) => {
  const max = Math.max(c.claimed.value, c.measured.value) || 1;
  const tone = c.insufficient ? 'insufficient' : c.reading.startsWith('Measured') && c.reading.includes('outside') ? 'contradicted' : 'supported';
  const bound = c.claimed.bound === 'max' ? 'at most' : c.claimed.bound === 'min' ? 'at least' : '';
  return (
    <Stack space="space.100">
      <Heading size="xsmall">Claimed vs measured</Heading>
      <Stack space="space.050">
        <Text>
          Claimed: {bound} {c.claimed.value.toLocaleString('en-US')} {c.unit}
        </Text>
        <Box xcss={barTrack}>
          <Box xcss={barClaimed(c.claimed.value / max)} />
        </Box>
        <Text>
          Measured in {c.measured.key}: {c.measured.value.toLocaleString('en-US')} {c.unit}
        </Text>
        <Box xcss={barTrack}>
          <Box xcss={barMeasured[tone](c.measured.value / max)} />
        </Box>
      </Stack>
      <Text>{c.reading}</Text>
    </Stack>
  );
};

const relationText = (relations) =>
  relations
    .map((r) => (r.kind === 'link' ? `Jira link to ${r.keys.join(', ')}` : r.kind === 'mention' ? `References ${r.keys.join(', ')} in its text` : 'Similar wording only (no link or reference, so who copied whom is unknown)'))
    .join(' · ');
const isInferred = (n) => n.relations.length > 0 && n.relations.every((r) => r.kind === 'inferred');

// One issue in the claim's history: key, role and title on one line, then only what explains its role.
const Node = ({ n, details, linkable }) => (
  <Box xcss={isInferred(n) ? nodeInferredStyle : nodeExplicitStyle}>
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <IssueKey issueKey={n.key} linkable={linkable} />
        <Lozenge appearance={n.role === 'disputes' ? 'removed' : n.role === 'evidence' ? 'success' : n.role === 'strengthens' ? 'moved' : 'default'}>
          {ROLE[n.role] ?? n.role}
        </Lozenge>
        <Text>{n.title}</Text>
        {details && n.source && <Lozenge>{n.source === 'ai' ? 'Read by AI' : 'Read by rules'}</Lozenge>}
      </Inline>
      {n.role === 'evidence' ? (
        <Stack space="space.050">
          {n.quote ? (
            <Text>
              <Em>&quot;{n.quote}&quot;</Em>
              {n.measurementBasis === 'exact' ? ' (decides the verdict)' : ''}
            </Text>
          ) : (
            <Text>Related issue. No statement in it qualified as evidence for this claim.</Text>
          )}
          {n.reasonText && <Text>Why it counts: {n.reasonText}</Text>}
          {n.limitation && <Text>Limit: &quot;{n.limitation}&quot;</Text>}
          {details && n.otherNote && <Text>Other note in this issue: &quot;{n.otherNote}&quot;</Text>}
        </Stack>
      ) : (
        details && (
          <Text>
            <Em>&quot;{n.quote}&quot;</Em>
            {n.certainty ? ` · certainty ${n.certainty.level}${n.certainty.cue ? ` ("${n.certainty.cue}")` : ''}` : ''}
          </Text>
        )
      )}
      {details && n.relations.length > 0 && <Text>{relationText(n.relations)}</Text>}
    </Stack>
  </Box>
);

// Stacked lanes, so nothing overflows sideways. Stating issues keep the engine's order (creation date).
const Provenance = ({ f, details, linkable }) => {
  const stating = f.graph.filter((n) => ['origin', 'repeats', 'strengthens'].includes(n.role));
  const against = f.graph.filter((n) => n.role === 'disputes');
  const evidence = f.graph.filter((n) => n.role === 'evidence');
  return (
    <Stack space="space.150">
      <Heading size="xsmall">Where the claim appears</Heading>
      <Stack space="space.075">
        {stating.map((n) => (
          <Node key={`${n.key}-${n.role}`} n={n} details={details} linkable={linkable} />
        ))}
      </Stack>
      {against.length > 0 && (
        <Stack space="space.075">
          <Heading size="xsmall">Disputed by</Heading>
          {against.map((n) => (
            <Node key={`${n.key}-d`} n={n} details={details} linkable={linkable} />
          ))}
        </Stack>
      )}
      <Stack space="space.075">
        <Heading size="xsmall">Test and measurement evidence</Heading>
        {evidence.length ? evidence.map((n) => <Node key={`${n.key}-e`} n={n} details={details} linkable={linkable} />) : <Text>None found.</Text>}
      </Stack>
      <Text>
        <Em>Solid border: explicit Jira link or issue reference. Dashed: grouped by similar wording only. Without a link or reference, Echo cannot tell which issue copied which; the order shown is creation date.</Em>
      </Text>
    </Stack>
  );
};

// Rejected candidates, with the engine's reason in plain words.
const Considered = ({ items, linkable }) => {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <Stack space="space.075">
      <Inline>
        <Button appearance="subtle" onClick={() => setOpen(!open)}>
          {`${open ? 'Hide' : 'Show'} considered, not counted (${items.length})`}
        </Button>
      </Inline>
      {open &&
        items.map((c, i) => (
          <Stack key={`c${i}`} space="space.025">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <IssueKey issueKey={c.key} linkable={linkable} />
              <Text>
                <Em>&quot;{c.statement}&quot;</Em>
              </Text>
            </Inline>
            <Text>Not counted: {c.reasonText ?? c.reason}.</Text>
          </Stack>
        ))}
    </Stack>
  );
};

// What to do next, a Jira issue to act in, and a validation task to paste into a new issue.
// Echo never creates issues itself.
const NextStep = ({ f, linkable }) => {
  const [showTask, setShowTask] = useState(false);
  const target = [...f.graph].reverse().find((n) => ['origin', 'repeats', 'strengthens'].includes(n.role))?.key;
  return (
    <Box xcss={neutralBoxStyle}>
      <Stack space="space.100">
        <Text>
          <Strong>Next step: </Strong>
          {f.nextStep}
        </Text>
        {f.task && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {linkable && target && (
              <Text>
                Open <IssueKey issueKey={target} linkable /> to link new evidence.
              </Text>
            )}
            <Button appearance="subtle" onClick={() => setShowTask(!showTask)}>
              {showTask ? 'Hide validation task' : 'Draft a validation task'}
            </Button>
          </Inline>
        )}
        {showTask && f.task && (
          <Stack space="space.050">
            <Text>Copy this into a new Jira issue. Echo does not create issues.</Text>
            <TextArea isReadOnly resize="vertical" value={`${f.task.summary}\n\n${f.task.description}`} />
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

const Detail = ({ f, linkable }) => {
  const [details, setDetails] = useState(false);
  useEffect(() => setDetails(false), [f.id]);
  return (
    <Stack space="space.200">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {status(f, true)}
          {f.negative && <Lozenge>Negative claim</Lozenge>}
        </Inline>
        <Heading size="small">{f.text}</Heading>
        <Text>{f.evidence.note}</Text>
      </Stack>
      {f.comparison && <Comparison c={f.comparison} />}
      <NextStep f={f} linkable={linkable} />
      <ConfidenceGap f={f} />
      <Provenance f={f} details={details} linkable={linkable} />
      <Considered items={f.considered} linkable={linkable} />
      <Text>{f.sources}</Text>
      <Inline>
        <Button appearance="subtle" onClick={() => setDetails(!details)}>
          {details ? 'Hide quotes and links' : 'Show quotes and links'}
        </Button>
      </Inline>
    </Stack>
  );
};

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
      <Text>{coverageText(res, view)}</Text>
      {res.mode === 'live-ai' && (
        <Text>
          <Em>This AI result is as of the time above. Re-audit refreshes the rule-based result; use Refresh in the AI panel to update this one.</Em>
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
