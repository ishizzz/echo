// Recorded AI demo: a saved Sonnet run on synthetic scenarios, replayed with no model calls.
import React, { useEffect, useState } from 'react';
import { Inline, Label, LoadingButton, SectionMessage, Select, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { AiResultView } from './AiAudit';

const RecordedDemo = () => {
  const [scenarios, setScenarios] = useState([]);
  const [selected, setSelected] = useState(null);
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('recordedScenarios').then((s) => {
      setScenarios(s);
      if (s.length) setSelected({ label: s[0], value: s[0] });
    });
  }, []);

  const show = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await invoke('recordedAudit', { scenario: selected.value });
      if (r.ok) setRes(r);
      else setError(r.reason);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" title="Recorded AI demo">
        <Text>
          Replays a saved Claude Sonnet run on synthetic sample issues. No model is called and nothing is charged. It
          shows what the AI-enhanced audit produces; it is not a live result.
        </Text>
      </SectionMessage>
      <Label labelFor="recorded-select">Scenario</Label>
      <Inline space="space.200" alignBlock="center">
        <Select
          inputId="recorded-select"
          options={scenarios.map((s) => ({ label: s, value: s }))}
          value={selected}
          onChange={(o) => {
            setSelected(o);
            setRes(null);
          }}
        />
        <LoadingButton appearance="primary" isLoading={loading} isDisabled={!selected} onClick={show}>
          Show recorded AI audit
        </LoadingButton>
      </Inline>
      {error && <Text>{error}</Text>}
      {res && <AiResultView res={res} />}
    </Stack>
  );
};

export default RecordedDemo;
