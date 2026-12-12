import { z } from 'zod';
import { MemoryError } from '../../error.ts';
import type { Extraction, Extractor } from '../../extraction/extractor.ts';
import {
  EXTRACTION_JSON_SCHEMA,
  EXTRACTION_SYSTEM_PROMPT,
  extractionUserMessage,
} from '../../extraction/prompt/index.ts';
import { type ClientOptions, createClient } from './client.ts';

export type OpenAICompatibleExtractorOptions = ClientOptions & {
  readonly model: string;
  /**
   * `json_schema` (default): the API enforces the shape, as OpenAI does.
   * `json_object`: only valid JSON is enforced; for APIs without schemas.
   */
  readonly responseFormat?: 'json_schema' | 'json_object';
};

const completionSchema = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable() }) }))
    .min(1),
});

/** An extractor for any API that speaks OpenAI's `/chat/completions`. */
export function openAICompatibleExtractor(
  options: OpenAICompatibleExtractorOptions,
): Extractor {
  const client = createClient(options);
  const responseFormat =
    (options.responseFormat ?? 'json_schema') === 'json_schema'
      ? {
          type: 'json_schema',
          json_schema: {
            name: 'memory_extraction',
            strict: true,
            schema: EXTRACTION_JSON_SCHEMA,
          },
        }
      : { type: 'json_object' };

  return {
    async extract(turns, known) {
      const body = await client.post(
        '/chat/completions',
        {
          model: options.model,
          messages: [
            { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
            { role: 'user', content: extractionUserMessage(turns, known) },
          ],
          response_format: responseFormat,
        },
        'extractor_failed',
      );
      const parsed = completionSchema.safeParse(body);
      const content = parsed.success
        ? parsed.data.choices[0]?.message.content
        : undefined;
      if (!content) {
        throw new MemoryError(
          'extractor_failed',
          `${client.provider} /chat/completions: no message content.`,
          { cause: parsed.error },
        );
      }
      // Unchecked here on purpose: `extract` validates every result.
      return dropNulls(parseJson(content, client.provider)) as Extraction;
    },
  };
}

function parseJson(content: string, provider: string): unknown {
  try {
    return JSON.parse(content);
  } catch (cause) {
    throw new MemoryError(
      'invalid_extraction',
      `${provider} returned text that is not JSON.`,
      { cause },
    );
  }
}

/**
 * Strict schemas make every field required, so "no supersedes" arrives as
 * null. The lib's shape leaves the field out instead. Anything else passes
 * through untouched for `extract` to validate.
 */
function dropNulls(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('add' in value)) return value;
  const { add } = value;
  if (!Array.isArray(add)) return value;
  return {
    ...value,
    add: add.map((item: unknown) => {
      if (!item || typeof item !== 'object' || !('supersedes' in item)) {
        return item;
      }
      if (item.supersedes !== null) return item;
      const { supersedes: _, ...rest } = item;
      return rest;
    }),
  };
}
