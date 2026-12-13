// MOCK dataset for the audit UI. Not read from Jira.
// IDs use a MOCK- prefix so they can't be confused with real issue keys.

export const MOCK_AUDIT = {
  isMock: true,
  scope: 'Release 2.4 (mock)',
  claims: [
    {
      id: 'claim-capacity',
      text: 'The system supports 50,000 concurrent users.',
      status: 'unverified',
      verdict:
        'Not verified. Three sources state the claim, but two Jira tickets repeat a single untested estimate. The only independent evidence, a load test, stopped at 30,000 users.',
      dimensions: {
        independence: {
          level: 'low',
          note: '3 sources, 1 independent origin. MOCK-112 and MOCK-131 trace back to the same estimate.',
        },
        empirical: {
          level: 'partial',
          note: 'Load test measured 30,000 concurrent users. Nothing at 50,000.',
        },
        certainty: {
          level: 'high',
          note: 'Rose from "should handle roughly 50k" to "Verified" without new evidence.',
        },
      },
      provenance: [
        {
          id: 'MOCK-DOC-1',
          kind: 'Design doc',
          title: 'Capacity planning notes',
          role: 'origin',
          quote: 'Back-of-envelope: current cluster should handle roughly 50k concurrent users.',
          note: 'Estimate. No test cited.',
        },
        {
          id: 'MOCK-112',
          kind: 'Jira ticket',
          title: 'Provision launch infrastructure',
          role: 'repeats',
          cites: 'MOCK-DOC-1',
          quote: 'System supports 50k concurrent users (per capacity plan).',
          note: 'Hedge dropped.',
        },
        {
          id: 'MOCK-131',
          kind: 'Jira ticket',
          title: 'Release readiness checklist',
          role: 'strengthens',
          cites: 'MOCK-112',
          quote: 'Verified: platform scales to 50,000 concurrent users.',
          note: 'Stated as verified. No new evidence attached.',
        },
        {
          id: 'MOCK-RPT-7',
          kind: 'Load test report',
          title: 'Pre-release load test',
          role: 'evidence',
          quote: 'Peak load 30,000 concurrent users. p95 latency 420 ms, 0 errors. Higher loads not tested.',
          note: 'Independent measurement. Covers 60% of the claimed load.',
        },
      ],
    },
    {
      id: 'claim-sso',
      text: 'SSO login works with all supported identity providers.',
      status: 'supported',
      verdict:
        'Supported. Two independent test runs cover every listed provider, and the ticket wording matches the evidence.',
      dimensions: {
        independence: { level: 'high', note: 'Automated and manual tests were run separately.' },
        empirical: { level: 'high', note: '3 of 3 providers passed, 214 automated checks.' },
        certainty: { level: 'medium', note: 'Ticket says "tested", consistent with the reports.' },
      },
      provenance: [
        {
          id: 'MOCK-140',
          kind: 'Jira ticket',
          title: 'SSO provider integration',
          role: 'origin',
          quote: 'SSO tested against Okta, Azure AD and Google.',
          note: 'Claim with linked evidence.',
        },
        {
          id: 'MOCK-RPT-9',
          kind: 'Test report',
          title: 'SSO integration suite',
          role: 'evidence',
          quote: '214 checks passed across 3 identity providers.',
          note: 'Automated run.',
        },
        {
          id: 'MOCK-RPT-10',
          kind: 'Test report',
          title: 'Manual QA sign-off',
          role: 'evidence',
          quote: 'Login, logout and session expiry verified for each provider.',
          note: 'Separate team, separate method.',
        },
      ],
    },
    {
      id: 'claim-migration',
      text: 'All payment records reconciled without discrepancies after the migration.',
      status: 'contradicted',
      verdict:
        'Contradicted. The reconciliation report found 12 mismatched payment records, so the records did not all reconcile.',
      dimensions: {
        independence: { level: 'medium', note: 'One ticket and one independent report.' },
        empirical: { level: 'contradicts', note: '12 of 1.2M payment records mismatched after migration.' },
        certainty: { level: 'high', note: 'Ticket states "all records reconciled" as fact.' },
      },
      provenance: [
        {
          id: 'MOCK-150',
          kind: 'Jira ticket',
          title: 'Migrate payments to new ledger',
          role: 'origin',
          quote: 'Migration done. All payment records reconciled without discrepancies.',
          note: 'No reconciliation linked.',
        },
        {
          id: 'MOCK-RPT-12',
          kind: 'Reconciliation report',
          title: 'Post-migration ledger check',
          role: 'evidence',
          quote: '12 payment records with amount mismatches out of 1,204,331.',
          note: 'Independent check. Disagrees with the ticket.',
        },
      ],
    },
  ],
};
