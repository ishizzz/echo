import React, { useEffect, useState } from 'react';
import {
  Code,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS_APPEARANCE = { done: 'success', indeterminate: 'inprogress', new: 'default' };

const truncate = (text, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// Each Jira link appears on both issues. Keep the outward side only, so each is listed once.
const collectLinks = (issues) =>
  issues.flatMap((issue) =>
    issue.links
      .filter((l) => l.direction === 'outward')
      .map((l) => ({ ...l, from: issue.key, rowKey: `${l.id ?? issue.key}-${l.key}` }))
  );

const IssueTable = ({ issues }) => (
  <DynamicTable
    rowsPerPage={20}
    head={{
      cells: [
        { key: 'key', content: 'Key' },
        { key: 'type', content: 'Type' },
        { key: 'status', content: 'Status' },
        { key: 'summary', content: 'Summary' },
        { key: 'description', content: 'Description' },
      ],
    }}
    rows={issues.map((i) => ({
      key: i.id ?? i.key,
      cells: [
        { key: 'key', content: <Code>{i.key}</Code> },
        { key: 'type', content: i.issueType ?? '-' },
        {
          key: 'status',
          content: i.status ? (
            <Lozenge appearance={STATUS_APPEARANCE[i.statusCategory] ?? 'default'}>{i.status}</Lozenge>
          ) : (
            '-'
          ),
        },
        { key: 'summary', content: i.summary || '-' },
        { key: 'description', content: i.description ? truncate(i.description) : '-' },
      ],
    }))}
  />
);

const LinkTable = ({ links }) => (
  <DynamicTable
    head={{
      cells: [
        { key: 'from', content: 'Issue' },
        { key: 'label', content: 'Relationship' },
        { key: 'to', content: 'Linked issue' },
      ],
    }}
    rows={links.map((l) => ({
      key: l.rowKey,
      cells: [
        { key: 'from', content: <Code>{l.from}</Code> },
        { key: 'label', content: l.label },
        { key: 'to', content: <Code>{l.key}</Code> },
      ],
    }))}
  />
);

const LiveIssues = () => {
  const [projects, setProjects] = useState(null);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('getProjects')
      .then((res) => (res.ok ? setProjects(res.projects) : setError(res.error.message)))
      .catch(() => setError('Could not load projects.'));
  }, []);

  const loadIssues = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await invoke('getProjectIssues', { projectId: selected.value });
      if (res.ok) setResult(res);
      else setError(res.error.message);
    } catch {
      setError('Could not load issues.');
    } finally {
      setLoading(false);
    }
  };

  const links = result ? collectLinks(result.issues) : [];

  return (
    <Stack space="space.300">
      <SectionMessage appearance="information" title="Live Jira data, not analyzed">
        <Text>
          Issues and links are shown exactly as Jira returns them. Echo has not extracted or checked any claims
          in this data yet.
        </Text>
      </SectionMessage>

      {projects === null && !error && <Spinner label="Loading projects" />}

      {projects && (
        <Stack space="space.100">
          <Label labelFor="project-select">Project</Label>
          <Inline space="space.200" alignBlock="center">
            <Select
              inputId="project-select"
              placeholder="Choose a project"
              options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.id }))}
              value={selected}
              onChange={setSelected}
            />
            <LoadingButton appearance="primary" isLoading={loading} isDisabled={!selected} onClick={loadIssues}>
              Load issues
            </LoadingButton>
          </Inline>
          {projects.length === 0 && <Text>No projects visible to you.</Text>}
        </Stack>
      )}

      {error && (
        <SectionMessage appearance="error" title="Jira request failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {result && result.issues.length === 0 && (
        <EmptyState header="No issues" description="This project has no issues you can see." />
      )}

      {result && result.issues.length > 0 && (
        <Stack space="space.300">
          <Text>
            {result.issues.length} issues retrieved
            {result.truncated ? ' (limit reached, older issues shown first)' : ''}.
          </Text>
          <IssueTable issues={result.issues} />

          <Heading size="small">Explicit issue links ({links.length})</Heading>
          {links.length ? <LinkTable links={links} /> : <Text>No issue links in this project.</Text>}
        </Stack>
      )}
    </Stack>
  );
};

export default LiveIssues;
