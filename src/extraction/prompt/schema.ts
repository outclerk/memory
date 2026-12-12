/**
 * JSON Schema for APIs that enforce a response shape (OpenAI strict mode).
 * Strict mode makes every field required, so "no supersedes" is null here,
 * where the lib's own shape (`extractionSchema`) leaves it out.
 */
export const EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['add', 'invalidate', 'summary'],
  properties: {
    summary: { type: 'string' },
    add: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'kind', 'turns', 'supersedes'],
        properties: {
          text: { type: 'string' },
          kind: { type: 'string', enum: ['fact', 'lesson'] },
          turns: {
            type: 'array',
            items: { type: 'integer' },
            minItems: 2,
            maxItems: 2,
          },
          supersedes: { type: ['string', 'null'] },
        },
      },
    },
    invalidate: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'reason'],
        properties: { id: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
} as const;
