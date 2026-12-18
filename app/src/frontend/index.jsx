import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Heading,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import MockAudit from "./MockAudit";
import LiveIssues from "./LiveIssues";
import DevEvaluation from "./DevEvaluation";
import RecordedDemo from "./RecordedDemo";
import { panelStyle } from "./styles";

const App = () => {
  // The dev tab appears only for the allowed account. The server enforces every gate on each call.
  const [evalStatus, setEvalStatus] = useState(null);
  useEffect(() => {
    invoke("llmEvalStatus").then(setEvalStatus, () => setEvalStatus(null));
  }, []);
  const showEval = evalStatus?.enabled && evalStatus.accountOk;

  return (
    <Stack space="space.200">
      <Stack space="space.100">
        <Heading size="large">Echo</Heading>
        <Text>
          Detect when repeated assumptions are mistaken for verified facts.
        </Text>
      </Stack>

      <Tabs id="echo-modes">
        <TabList>
          <Tab>Demo audit (mock)</Tab>
          <Tab>Recorded AI demo</Tab>
          <Tab>Live Jira data</Tab>
          {showEval && <Tab>LLM evaluation (dev)</Tab>}
        </TabList>
        <TabPanel>
          <Box xcss={panelStyle}>
            <MockAudit />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panelStyle}>
            <RecordedDemo />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panelStyle}>
            <LiveIssues />
          </Box>
        </TabPanel>
        {showEval && (
          <TabPanel>
            <Box xcss={panelStyle}>
              <DevEvaluation status={evalStatus} />
            </Box>
          </TabPanel>
        )}
      </Tabs>
      {evalStatus?.enabled && !evalStatus.accountOk && (
        <Text>
          LLM evaluation is enabled here, but not for this account (
          {evalStatus.accountId}).
        </Text>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
