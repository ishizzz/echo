// Dev-only LLM evaluation controls. The server enforces every limit; this tab only drives the calls.
import React, { useState } from 'react';
import { Button, Code, CodeBlock, Inline, LoadingButton, SectionMessage, Select, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const SMOKE = { scenario: 'pipeline-cutover', key: 'EVAL-5' };
const RUN_OPTIONS = [1, 2, 3].map((n) => ({ label: `${n} run${n > 1 ? 's' : ''}`, value: n }));

const usd = (n) => `$${(n ?? 0).toFixed(4)}`;

const DevEvaluation = ({ status: initial }) => {
  const [status, setStatus] = useState(initial);
  const [model, setModel] = useState({ label: initial.models?.[0], value: initial.models?.[0] });
  const [runs, setRuns] = useState(RUN_OPTIONS[0]);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState([]);
  const [stopped, setStopped] = useState(null);
  const [selfTest, setSelfTest] = useState(null);

  const say = (line) => setLines((prev) => [...prev.slice(-40), line]);
  const refresh = () => invoke('llmEvalStatus').then(setStatus);
  const ledger = status.ledger ?? {};
  const blocked = !status.allowed || Boolean(status.killed) || !ledger.ok;

  // Calls run one at a time and are never retried: a failed call may still have been billed.
  const run = async (jobs) => {
    setBusy(true);
    setStopped(null);
    try {
      let last = 0;
      for (const job of jobs) {
        // At most 15 calls a minute, under the server's limit of 20, so no issue is lost to a rate refusal.
        await new Promise((r) => setTimeout(r, Math.max(0, last + 4000 - Date.now())));
        last = Date.now();
        const res = await invoke('llmEvalCall', job);
        if (!res.ok) {
          setStopped(job.heldout ? `${res.reason} Held-out run stopped; coverage is incomplete.` : `${res.reason} Falling back to the rule engine.`);
          break;
        }
        const r = res.record;
        say(
          `${job.runId} ${job.scenario} ${job.key}: ${r.error ? `error ${r.error}` : `${res.summary.accepted} ok, ${res.summary.rejected} rejected`} · ${r.usage?.input_tokens ?? '?'}+${r.usage?.output_tokens ?? '?'} tokens · ${usd(r.chargedUsd)} · ${r.ms} ms`
        );
        if (res.stop || r.billing !== 'settled') {
          setStopped(`Stopped: billing ${r.billing} for ${job.key}. Check before continuing.`);
          break;
        }
      }
    } catch (e) {
      setStopped(e.message || 'Evaluation call failed.');
    } finally {
      await refresh().catch(() => {});
      setBusy(false);
    }
  };

  const act = (name) => async () => {
    setBusy(true);
    const res = await invoke(name).catch((e) => ({ ok: false, reason: e.message }));
    if (!res.ok) setStopped(res.reason ?? 'Refused.');
    await refresh().catch(() => {});
    setBusy(false);
  };

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const smoke = () => run([{ ...SMOKE, model: 'claude-sonnet-5-5', runId: `smoke-${stamp}` }]);
  const evaluate = () => {
    const short = model.value.includes('haiku') ? 'haiku' : 'sonnet';
    const jobs = [];
    for (let n = 1; n <= runs.value; n += 1) {
      for (const [scenario, keys] of Object.entries(status.scenarios).filter(([name]) => !name.startsWith('heldout-'))) {
        for (const key of keys) jobs.push({ scenario, key, model: model.value, runId: `${short}-${stamp}-r${n}` });
      }
    }
    return run(jobs);
  };

  // Held-out pass: Sonnet only, resumable. Issues already settled, failed or refused in this pass are skipped.
  const [heldout, setHeldout] = useState(null);
  const loadHeldout = async () => {
    const st = await invoke('llmHeldoutState').catch((e) => ({ ok: false, reason: e.message }));
    setHeldout(st);
    return st;
  };
  const runHeldout = async () => {
    const st = await loadHeldout();
    if (!st.ok) return setStopped(st.reason);
    const jobs = Object.entries(st.issues)
      .filter(([, state]) => state === 'pending')
      .map(([id]) => {
        const [scenario, key] = id.split('/');
        return { scenario, key, model: 'claude-sonnet-5-5', heldout: true, runId: st.runId };
      });
    await run(jobs);
    await loadHeldout();
  };
  const counts = heldout?.issues ? Object.values(heldout.issues).reduce((a, v) => ({ ...a, [v]: (a[v] ?? 0) + 1 }), {}) : null;

  return (
    <Stack space="space.200">
      <SectionMessage appearance="warning" title="Development only: paid model calls">
        <Text>
          Sends bundled synthetic issues to Forge LLMs. Never reads Jira. Ceiling {usd(status.limits?.ceilingUsd)} estimated,
          across all calls ever made from this installation.
        </Text>
      </SectionMessage>
      {!status.allowed && (
        <SectionMessage appearance="error" title="Not allowed here">
          <Text>{status.reason}</Text>
          <Text>
            Installation: <Code>{status.installContext ?? 'unknown'}</Code>
          </Text>
        </SectionMessage>
      )}
      {status.killed && (
        <SectionMessage appearance="error" title="Paid calls switched off">
          <Text>{status.killed}</Text>
        </SectionMessage>
      )}
      {ledger.ok ? (
        <Text>
          Reserved and spent (estimated): <Code>{usd(ledger.totalUsd)}</Code> of {usd(ledger.ceilingUsd)} over {ledger.calls}{' '}
          calls.
        </Text>
      ) : (
        <Inline space="space.200" alignBlock="center">
          <Text>Spend ledger: {ledger.reason}</Text>
          {status.allowed && (
            <Button onClick={act('llmBudgetInit')} isDisabled={busy}>
              Create ledger
            </Button>
          )}
        </Inline>
      )}
      <Inline space="space.200" alignBlock="center" shouldWrap>
        <Button onClick={smoke} isDisabled={busy || blocked}>
          Smoke test (Sonnet, 1 issue)
        </Button>
        <Select
          options={(status.models ?? []).map((m) => ({ label: m, value: m }))}
          value={model}
          onChange={setModel}
          isDisabled={busy || blocked}
        />
        <Select options={RUN_OPTIONS} value={runs} onChange={setRuns} isDisabled={busy || blocked} />
        <LoadingButton appearance="primary" isLoading={busy} isDisabled={blocked} onClick={evaluate}>
          Run evaluation
        </LoadingButton>
        <Button
          onClick={async () => {
            setBusy(true);
            setSelfTest(await invoke('llmSelfTest').catch((e) => ({ error: e.message })));
            setBusy(false);
          }}
          isDisabled={busy}
        >
          Self-test (no model calls)
        </Button>
        <Button appearance="danger" onClick={act('llmKill')} isDisabled={Boolean(status.killed)}>
          Switch off paid calls
        </Button>
      </Inline>
      {status.heldout && (
        <SectionMessage appearance="warning" title={`Held-out evaluation (${status.heldout.runId})`}>
          <Text>
            Sonnet only. Separate ceiling: {usd(status.heldout.cap?.totalUsd)} of {usd(status.heldout.cap?.ceilingUsd)} reserved
            and spent. Resuming skips issues already done. If the ceiling is reached, the run stops and is reported as
            incomplete.
          </Text>
          <Inline space="space.200" alignBlock="center">
            <Button onClick={loadHeldout} isDisabled={busy}>
              Check held-out progress
            </Button>
            <LoadingButton appearance="primary" isLoading={busy} isDisabled={blocked} onClick={runHeldout}>
              Run or resume held-out pass
            </LoadingButton>
          </Inline>
          {counts && <Text>{Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · ')}</Text>}
        </SectionMessage>
      )}
      {stopped && (
        <SectionMessage appearance="error" title="Stopped">
          <Text>{stopped}</Text>
        </SectionMessage>
      )}
      {selfTest && <CodeBlock language="json" text={JSON.stringify(selfTest, null, 2)} />}
      <Stack space="space.050">
        {lines.map((line, i) => (
          <Text key={i}>{line}</Text>
        ))}
      </Stack>
    </Stack>
  );
};

export default DevEvaluation;
