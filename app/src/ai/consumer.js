// Background consumer for the AI audit queue. One issue per event; see ai/audit.js.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { processEvent } from './audit.js';

export const handler = async (event, context) => {
  await processEvent(event?.body ?? {}, { store: kvs, env: process.env, context: context ?? {}, chat });
};
