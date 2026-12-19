// AI-enhanced audit: the live, paid and gated run. Results use the same audit screen, labelled as live AI.
import React, { useEffect, useRef, useState } from 'react';
import { Button, Heading, Inline, LoadingButton, ProgressBar, SectionMessage, Stack, Strong, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditScreen from './AuditScreen';

const usd = (n) => `$${n.toFixed(2)}`;

const POLL_MS = 4000;

const LiveAiAudit = ({ project }) => {
  const [estimate, setEstimate] = useState(null);
  const [job, setJob] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const timer = useRef(null);
  const payload = { projectId: project.value, projectName: project.label };

  useEffect(() => {
    setEstimate(null);
    setJob(null);
    setResult(null);
    setError(null);
    invoke('aiAuditEstimate', payload).then(setEstimate, () => setEstimate({ ok: false }));
    return () => clearTimeout(timer.current);
  }, [project.value]);

  const loadResult = async (jobId) => {
    const res = await invoke('aiAuditResult', { ...payload, jobId });
    invoke('aiAuditEstimate', payload).then(setEstimate, () => {});
    if (res.ok) setResult(res);
    else setError(res.error?.message ?? 'Could not load the AI audit.');
  };

  const poll = async (jobId) => {
    const s = await invoke('aiAuditStatus', { jobId }).catch(() => null);
    if (!s?.ok) {
      setError('Lost track of the AI audit job. Results so far are shown with rule-based fallback.');
      await loadResult(jobId);
      return;
    }
    setJob(s);
    if (s.status === 'running') timer.current = setTimeout(() => poll(jobId), POLL_MS);
    else await loadResult(jobId);
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await invoke('aiAuditStart', payload);
      if (!res.ok) setError(res.reason ?? res.error?.message ?? 'Could not start.');
      else if (!res.jobId) await loadResult(null);
      else poll(res.jobId);
    } finally {
      setBusy(false);
    }
  };

  if (!estimate) return <Text>Checking whether AI-enhanced audit is available…</Text>;
  if (!estimate.ok || !estimate.enabled) {
    return (
      <SectionMessage appearance="information" title="AI-enhanced audit">
        <Text>{estimate.reason ?? 'AI-enhanced audit is not available right now. The audit above was completed by the rule-based engine and may miss some claims.'}</Text>
      </SectionMessage>
    );
  }
  const { plan } = estimate;
  const running = job?.status === 'running';

  return (
    <Stack space="space.200">
      <Heading size="small">AI-enhanced audit (Claude Sonnet via Forge LLMs)</Heading>
      <Text>
        {plan.calls} issue{plan.calls === 1 ? '' : 's'} to send, {plan.cached} already analyzed (no cost)
        {plan.skipped ? `, ${plan.skipped} over this audit's limit (run again to continue)` : ''}. Maximum cost{' '}
        <Strong>{usd(plan.maxUsd)}</Strong> reserved, capped at $0.25 per audit. Issue text stays in Atlassian.
      </Text>
      <Inline space="space.200" alignBlock="center">
        <LoadingButton appearance="primary" isLoading={busy || running} onClick={start}>
          {plan.calls ? `Run AI audit (up to ${usd(plan.maxUsd)})` : 'Show AI audit (no cost)'}
        </LoadingButton>
        {result && !running && <Button onClick={() => loadResult(job?.jobId ?? null)}>Refresh</Button>}
      </Inline>
      {running && (
        <Stack space="space.050">
          <ProgressBar value={job.total ? job.done / job.total : 0} />
          <Text>
            {job.done} of {job.total} issues processed. You can leave this page; the job continues.
          </Text>
        </Stack>
      )}
      {job?.status === 'stalled' && <SectionMessage appearance="warning" title="The AI job stopped early"><Text>Unprocessed issues use rules below.</Text></SectionMessage>}
      {error && <SectionMessage appearance="error" title="AI audit"><Text>{error}</Text></SectionMessage>}
      {result && <AuditScreen key={result.generatedAt} res={result} />}
    </Stack>
  );
};

export default LiveAiAudit;
