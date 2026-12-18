import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Heading, Stack, Tab, TabList, TabPanel, Tabs, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import LiveIssues from './LiveIssues';
import RecordedDemo from './RecordedDemo';
import Developer from './Developer';
import { panelStyle } from './styles';

const App = () => {
  // The Developer tab is shown only to the allowed account; every developer resolver checks again on the server.
  const [dev, setDev] = useState(false);
  useEffect(() => {
    invoke('devAccess').then((r) => setDev(Boolean(r?.allowed)), () => setDev(false));
  }, []);

  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading size="large">Echo</Heading>
        <Text>Finds claims in Jira that sound certain but were never measured, and shows where they came from.</Text>
      </Stack>
      <Tabs id="echo-modes">
        <TabList>
          <Tab>Live audit</Tab>
          <Tab>Explore demo</Tab>
          {dev && <Tab>Developer</Tab>}
        </TabList>
        <TabPanel>
          <Box xcss={panelStyle}>
            <LiveIssues />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panelStyle}>
            <RecordedDemo />
          </Box>
        </TabPanel>
        {dev && (
          <TabPanel>
            <Box xcss={panelStyle}>
              <Developer />
            </Box>
          </TabPanel>
        )}
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
