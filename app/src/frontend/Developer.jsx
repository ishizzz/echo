// Developer tools: the mock audit and the paid-call evaluation. Server-side gated as well.
import React, { useEffect, useState } from 'react';
import { Stack, Tab, TabList, TabPanel, Tabs, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import MockAudit from './MockAudit';
import DevEvaluation from './DevEvaluation';

const Developer = () => {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    invoke('llmEvalStatus').then(setStatus, () => setStatus(null));
  }, []);
  return (
    <Tabs id="echo-dev">
      <TabList>
        <Tab>LLM evaluation</Tab>
        <Tab>Mock audit</Tab>
      </TabList>
      <TabPanel>
        <Stack space="space.200">{status?.enabled && status.accountOk ? <DevEvaluation status={status} /> : <Text>LLM evaluation is not enabled here.</Text>}</Stack>
      </TabPanel>
      <TabPanel>
        <MockAudit />
      </TabPanel>
    </Tabs>
  );
};

export default Developer;
