// The tool the model must call. Its arguments map onto the Claim schema (engine/claim.js),
// minus everything we derive ourselves: ids, issue keys, references and the extractor label.
// There is no field for verdicts, statuses, evidence links or provenance.
import { KINDS, METRICS, SCOPES, STATISTICS, UNITS } from '../engine/claim.js';

export const TOOL_NAME = 'record_statements';

const quantity = {
  type: 'object',
  additionalProperties: false,
  required: ['number_text', 'value', 'unit', 'bound', 'strict'],
  properties: {
    number_text: { type: 'string', description: 'The number exactly as written in the quote, e.g. "50k" or "1,204,331".' },
    value: { type: 'number', description: 'Its numeric value, e.g. 50000.' },
    unit: { type: 'string', enum: UNITS },
    bound: {
      type: ['string', 'null'],
      enum: ['min', 'max', null],
      description: 'Only if the quote states a limit: min for "at least"/"more than", max for "under"/"at most". null for exact values and readings.',
    },
    strict: { type: 'boolean', description: 'true only for "under", "below", "more than", "over". false when bound is null.' },
  },
};

const statement = {
  type: 'object',
  additionalProperties: false,
  required: ['field', 'quote', 'kind', 'polarity', 'quantities', 'certainty', 'outcome', 'about'],
  properties: {
    field: { type: 'string', enum: ['summary', 'description'] },
    quote: { type: 'string', description: 'One sentence copied exactly from that field. Never paraphrase.' },
    kind: {
      type: 'string',
      enum: KINDS,
      description:
        'assertion: states something as fact or estimate. target: a goal or requirement. ' +
        'measurement: reports an observed result. limitation: says what was not tested.',
    },
    polarity: { type: 'string', enum: ['affirmed', 'negated'] },
    quantities: { type: 'array', items: quantity, description: 'Only numbers with one of the listed units. May be empty.' },
    certainty: {
      type: 'object',
      additionalProperties: false,
      required: ['level', 'cue'],
      properties: {
        level: { type: 'string', enum: ['low', 'medium', 'high'] },
        cue: { type: ['string', 'null'], description: 'The word that shows it, copied from the quote, or null.' },
      },
    },
    outcome: { type: ['string', 'null'], enum: ['pass', 'fail', 'recovered', null], description: 'Measurements only.' },
    about: {
      type: 'object',
      additionalProperties: false,
      required: ['subject', 'metric', 'statistic', 'scope'],
      properties: {
        subject: { type: 'string', description: 'The system or component, 1-4 words, e.g. "ingest service".' },
        metric: { type: ['string', 'null'], enum: [...METRICS, null] },
        statistic: { type: ['string', 'null'], enum: [...STATISTICS, null] },
        scope: { type: ['string', 'null'], enum: [...SCOPES, null] },
      },
    },
  },
};

export const CLAIM_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAME,
    description: 'Record every factual statement, goal, measured result and test limitation in the issue.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['statements'],
      properties: { statements: { type: 'array', items: statement } },
    },
  },
};
