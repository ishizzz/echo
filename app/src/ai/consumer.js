// Background consumer for the AI audit queue. One issue per event; see ai/audit.js.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { processEvent } from './audit.js';
import { withRuntimeEnvironment } from '../eval/environment.js';

export const handler = async (event, context) => {
  // The environment type comes from the Forge runtime; without it the paid-call gate refuses.
  const runtimeContext = withRuntimeEnvironment(context);
  await processEvent(event?.body ?? {}, { store: kvs, env: process.env, context: runtimeContext, chat });
};
