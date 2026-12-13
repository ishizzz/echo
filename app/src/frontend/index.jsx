import React from 'react';
import ForgeReconciler, { Box, Heading, Stack, Tab, TabList, TabPanel, Tabs, Text } from '@forge/react';
import MockAudit from './MockAudit';
import LiveIssues from './LiveIssues';
import { panelStyle } from './styles';

const App = () => (
  <Stack space="space.200">
    <Stack space="space.100">
      <Heading size="large">Echo</Heading>
      <Text>Detect when repeated assumptions are mistaken for verified facts.</Text>
    </Stack>

    <Tabs id="echo-modes">
      <TabList>
        <Tab>Demo audit (mock)</Tab>
        <Tab>Live Jira data</Tab>
      </TabList>
      <TabPanel>
        <Box xcss={panelStyle}>
          <MockAudit />
        </Box>
      </TabPanel>
      <TabPanel>
        <Box xcss={panelStyle}>
          <LiveIssues />
        </Box>
      </TabPanel>
    </Tabs>
  </Stack>
);

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
