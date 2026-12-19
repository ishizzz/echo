# Echo privacy policy

Last updated: December 19, 2026

Echo is a Jira Cloud app built on Atlassian Forge. It reads Jira issues to find engineering claims and check them against recorded evidence. This policy describes what the app actually does, and is based on its source code in this repository.

## Summary

- Echo only reads Jira. It never creates, edits or deletes issues.
- In the version you install, Echo stores no issue content and no personal data.
- Echo runs entirely on Atlassian's Forge platform. It sends no data to any server outside Atlassian, and has no analytics, tracking or cookies.

## What Echo reads

When you open Echo and run an audit, it reads, **as you** and with your Jira permissions:

- the list of projects you can see
- for the project you choose (up to 500 issues): summary, description, issue type, status, priority, labels, parent, created and updated dates, and issue links

Echo can only see what you can already see in Jira. It asks Atlassian for two permissions: `read:jira-work` (read issues) and `storage:app` (app storage on Atlassian).

## How it is processed

The audit runs inside Echo's Forge function on Atlassian's infrastructure. The results go back only to your browser session. Issue content is processed in memory for that request, and the installed app does not save it.

The **Explore demo** tab replays fictional sample data bundled with the app. It reads nothing from your site.

## What is stored

**Installations from the public installation link (production):** nothing. Every feature that writes to app storage is disabled outside the developer's own development installation, and the code refuses those writes.

**AI-enhanced audit:** this is not available in the installed app. No issue text is sent to an AI model.

**Developer's own development site only:** the developer can run an AI-enhanced audit on allowlisted test projects containing synthetic data. In that environment Echo:

- sends issue key, type, summary and description to Claude through Forge LLMs, which is hosted by Atlassian
- stores those issue snapshots, the model output, the job status, the developer's Atlassian account ID and a spending ledger in Forge app storage

This never happens on any other installation.

## Logs

If a Jira request fails, Echo writes the HTTP status and Jira's error message to the Forge logs. Only the app developer can see those logs, and Atlassian retains them under its Forge policies. Normal audits write no logs.

## Sharing

Echo does not sell, share or transfer data to anyone. The only services involved are Atlassian's own (Jira Cloud and the Forge platform).

## Retention and deletion

The installed app stores nothing, so there is nothing to delete. If app storage is ever used and the app is uninstalled, Atlassian deletes it under its [Forge storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).

## Changes and contact

If Echo's data handling changes, this policy will be updated in this repository with a new date.

For questions, open an issue at https://github.com/ishizzz/echo/issues.
