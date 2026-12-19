// Explore demo: a recorded Claude Sonnet run on synthetic issues, replayed with no model calls.
import React, { useEffect, useState } from 'react';
import { Inline, Label, Select, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditScreen from './AuditScreen';

const RecordedDemo = () => {
  const [scenarios, setScenarios] = useState(null);
  const [selected, setSelected] = useState(null);
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);

  const load = async (option) => {
    setSelected(option);
    setRes(null);
    setError(null);
    const r = await invoke('recordedAudit', { scenario: option.value }).catch((e) => ({ ok: false, reason: e.message }));
    if (r.ok) setRes(r);
    else setError(r.reason);
  };

  useEffect(() => {
    invoke('recordedScenarios').then((list) => {
      const options = list.map((s) => ({ label: s.name, value: s.id }));
      setScenarios(options);
      const first = options.find((o) => o.value === 'release-readiness') ?? options[0];
      if (first) load(first);
    });
  }, []);

  return (
    <Stack space="space.250">
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Label labelFor="recorded-select">Sample project</Label>
        <Select inputId="recorded-select" options={scenarios ?? []} value={selected} onChange={load} isLoading={!scenarios} />
      </Inline>
      {error && <Text>{error}</Text>}
      {!res && !error && <Spinner label="Loading the recorded audit" />}
      {res && <AuditScreen key={res.audit.scope} res={res} />}
    </Stack>
  );
};

export default RecordedDemo;
