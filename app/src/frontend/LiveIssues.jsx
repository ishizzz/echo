// Live audit: the free rule-based audit of a Jira project, plus the AI-enhanced audit where it is enabled.
import React, { useEffect, useState } from 'react';
import { Box, Heading, Inline, Label, LoadingButton, SectionMessage, Select, Spinner, Stack, Strong, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditScreen from './AuditScreen';
import LiveAiAudit from './AiAudit';
import { neutralBoxStyle } from './styles';

// First-run guidance, shown until an audit runs.
const GettingStarted = () => (
  <Box xcss={neutralBoxStyle}>
    <Stack space="space.100">
      <Heading size="small">Repetition is not verification</Heading>
      <Text>
        Engineering claims such as "supports 50,000 users" or "load testing done" often get more certain each time they are copied into another ticket. Echo finds these claims, traces
        them back to where they started, and checks whether any issue actually measured them.
      </Text>
      <Text>
        <Strong>1.</Strong> Choose a project and select Run audit. Echo only reads issues you can already see, changes nothing, and keeps everything inside Atlassian.
      </Text>
      <Text>
        <Strong>2.</Strong> Open a finding to see its verdict, the exact evidence, and every issue that repeats it.
      </Text>
      <Text>
        <Strong>3.</Strong> Add or link the missing evidence in Jira, then run the audit again.
      </Text>
      <Text>No project with claims yet? Open Explore demo to see Echo on a sample release.</Text>
    </Stack>
  </Box>
);

const LiveIssues = () => {
  const [projects, setProjects] = useState(null);
  const [selected, setSelected] = useState(null);
  const [audit, setAudit] = useState(null);
  const [auditing, setAuditing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('getProjects')
      .then((res) => (res.ok ? setProjects(res.projects) : setError(res.error.message)))
      .catch(() => setError('Could not load projects.'));
  }, []);

  const runAudit = async () => {
    setAuditing(true);
    setError(null);
    setAudit(null);
    try {
      const res = await invoke('auditProject', { projectId: selected.value, projectName: selected.label });
      if (res.ok) setAudit(res);
      else setError(res.error.message);
    } catch {
      setError('Audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  return (
    <Stack space="space.250">
      {projects === null && !error && <Spinner label="Loading projects" />}
      {projects && (
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Label labelFor="project-select">Project</Label>
          <Select
            inputId="project-select"
            placeholder="Choose a project"
            options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.id }))}
            value={selected}
            onChange={(o) => {
              setSelected(o);
              setAudit(null);
            }}
          />
          <LoadingButton appearance="primary" isLoading={auditing} isDisabled={!selected} onClick={runAudit}>
            Run audit
          </LoadingButton>
          {projects.length === 0 && <Text>No projects visible to you.</Text>}
        </Inline>
      )}
      {error && (
        <SectionMessage appearance="error" title="Jira request failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {!audit && !auditing && !error && projects && <GettingStarted />}
      {audit && <AuditScreen key={audit.audit.scope} res={audit} />}
      {audit && <LiveAiAudit project={selected} />}
    </Stack>
  );
};

export default LiveIssues;
