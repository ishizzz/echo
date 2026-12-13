import React, { useState } from 'react';
import { Inline, LoadingButton, SectionMessage, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditView from './AuditView';

const MockAudit = () => {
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
      <SectionMessage appearance="warning" title="Mock data">
        <Text>
          This demo audit uses a built-in sample dataset. It does not read your Jira issues. All MOCK- identifiers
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

      {audit && <AuditView audit={audit} />}
    </Stack>
  );
};

export default MockAudit;
