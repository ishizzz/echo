// An issue key that opens the real Jira issue in a new tab. Keys from the bundled synthetic demo are not
// Jira issues on this site, so they are shown as plain text and marked as samples.
import React, { useEffect, useState } from 'react';
import { Code, Link, LinkButton, Text } from '@forge/react';
import { router } from '@forge/bridge';

const urls = new Map();

// asButton: show it as a button ("Open LARK-30") for actions, rather than as an inline link.
const IssueKey = ({ issueKey, linkable, asButton = false }) => {
  const [href, setHref] = useState(linkable ? (urls.get(issueKey) ?? null) : null);
  useEffect(() => {
    if (!linkable || href) return;
    router
      .getUrl({ target: 'issue', issueKey })
      .then((url) => {
        if (!url) return;
        urls.set(issueKey, url.toString());
        setHref(url.toString());
      })
      .catch(() => {});
  }, [issueKey, linkable]);

  if (asButton) {
    if (!linkable || !href) return null;
    return (
      // Same URL as the inline key, opened in a new tab so the audit workspace stays as it is.
      <LinkButton appearance="default" href={href} target="_blank">
        {`Open ${issueKey}`}
      </LinkButton>
    );
  }
  if (!linkable) return <Code>{issueKey} (sample)</Code>;
  if (!href) return <Code>{issueKey}</Code>;
  return (
    <Text>
      <Link href={href} openNewTab>
        {issueKey}
      </Link>
    </Text>
  );
};

export default IssueKey;
