// The Forge environment this function runs in (DEVELOPMENT, STAGING or PRODUCTION), read from the Forge
// runtime rather than from the request, so a caller cannot supply it. Returns null when it is unavailable,
// and the paid-call gate treats null as "not development".
import { getAppContext } from '@forge/api';

export function runtimeEnvironmentType() {
  try {
    return getAppContext()?.environmentType ?? null;
  } catch {
    return null;
  }
}

// The invocation context with the environment type replaced by the runtime's.
export const withRuntimeEnvironment = (context) => ({ ...(context ?? {}), environmentType: runtimeEnvironmentType() });
