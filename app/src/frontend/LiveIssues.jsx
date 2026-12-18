// Live audit: the free rule-based audit of a Jira project, plus the AI-enhanced audit where it is enabled.
import React, { useEffect, useState } from 'react';
import { Inline, Label, LoadingButton, SectionMessage, Select, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import AuditScreen from './AuditScreen';
import LiveAiAudit from './AiAudit';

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
      {!audit && !error && projects?.length > 0 && (
        <Text>Choose a project and run the free rule-based audit. Echo reads issues with your Jira permissions and changes nothing.</Text>
      )}
      {audit && <AuditScreen key={audit.audit.scope} res={audit} />}
      {audit && <LiveAiAudit project={selected} />}
    </Stack>
  );
};

export default LiveIssues;
