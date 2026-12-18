// Per-call and rate limits for the dev-only LLM evaluation. The spend ceiling lives in budget.js.
export const LIMITS = Object.freeze({
  maxOutputTokens: 2000, // per call
  maxRequestBytes: 60_000, // larger requests are refused, which keeps the worst case small
  maxCallsPerMinute: 20,
  maxCallsTotal: 400,
  maxRetries: 0, // never retried automatically: a failed call may still have been billed
});

export const MODELS = Object.freeze(['claude-sonnet-5-5', 'claude-haiku-5-5']);
