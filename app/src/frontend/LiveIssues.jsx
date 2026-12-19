// Live audit: the free rule-based audit of a Jira project, plus the AI-enhanced audit where it is enabled.
import React, { useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, LoadingButton, SectionMessage, Select, Spinner, Stack, Strong, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditScreen from './AuditScreen';
import LiveAiAudit from './AiAudit';
import { neutralBoxStyle } from './styles';

// First-run guidance, shown until an audit runs.
const GettingStarted = ({ openDemo }) => (
  <Box xcss={neutralBoxStyle}>
    <Stack space="space.100">
      <Heading size="small">Repetition is not verification</Heading>
      <Text>
        Claims like "supports 50,000 users" often sound more certain each time they are copied into another ticket. Echo finds such claims, shows where they appear, and checks
        whether any issue actually tested them.
      </Text>
      <Text>
        <Strong>Audit:</Strong> choose a project and select Run audit. <Strong>Investigate:</Strong> open a finding to see its verdict and the deciding evidence.{' '}
        <Strong>Act:</Strong> record the missing test in Jira, then re-audit.
      </Text>
      <Text>Echo only reads issues you can see and changes nothing in Jira.</Text>
      <Inline>
        <Button appearance="subtle" onClick={openDemo}>
          No project with claims yet? Explore the demo
        </Button>
      </Inline>
    </Stack>
  </Box>
);

const LiveIssues = ({ openDemo }) => {
  const [projects, setProjects] = useState(null);
  const [selected, setSelected] = useState(null);
  const [audit, setAudit] = useState(null);
  // The AI-enhanced result, when one is shown; it replaces the rule-based result in the same workspace.
  const [aiResult, setAiResult] = useState(null);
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
    setAiResult(null);
    try {
      const res = await invoke('auditProject', { projectId: selected.value, projectName: selected.label });
      if (res.ok) setAudit({ ...res, auditedAt: new Date().toISOString() });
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
              setAiResult(null);
            }}
          />
          {/* Once a project is audited, Re-audit in the workspace runs it again; choosing another project brings this back. */}
          {!audit && (
            <LoadingButton appearance="primary" isLoading={auditing} isDisabled={!selected} onClick={runAudit}>
              Run audit
            </LoadingButton>
          )}
          {projects.length === 0 && <Text>No projects visible to you.</Text>}
        </Inline>
      )}
      {error && (
        <SectionMessage appearance="error" title="Jira request failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {!audit && auditing && <Spinner label="Reading issues and checking claims" />}
      {!audit && !auditing && !error && projects && <GettingStarted openDemo={openDemo} />}
      {audit && <LiveAiAudit project={selected} onResult={setAiResult} />}
      {audit && (
        <AuditScreen
          key={`${audit.audit.scope}-${(aiResult ?? audit).mode}`}
          res={aiResult ?? audit}
          onReaudit={runAudit}
          reauditing={auditing}
          onShowRules={aiResult ? () => setAiResult(null) : null}
        />
      )}
    </Stack>
  );
};

export default LiveIssues;
