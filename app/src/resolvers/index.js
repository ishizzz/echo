import Resolver from '@forge/resolver';
import { MOCK_AUDIT } from '../data/mockAudit';

const resolver = new Resolver();

// Returns the mock audit. Will be replaced by real Jira analysis.
resolver.define('runAudit', () => ({
  ...MOCK_AUDIT,
  completedAt: new Date().toISOString(),
}));

export const handler = resolver.getDefinitions();
