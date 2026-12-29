import { z } from 'zod';
import type { Embedder } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import { type ClientOptions, createClient } from './client.ts';

/** Inputs per request. OpenAI accepts 2,048; smaller keeps bodies modest. */
const BATCH_SIZE = 128;

/** Sizes of the models we know, so opening a store needs no probe call. */
const KNOWN_DIMS: Readonly<Record<string, number>> = {
  'text-embedding-3-small': 1536,
  'text-embedding-3-large': 3072,
  'text-embedding-ada-002': 1536,
};

export type OpenAICompatibleEmbedderOptions = ClientOptions & {
  readonly model: string;
  /** The model's vector size. Omitted: known models, else probed on open. */
  readonly dims?: number;
  /** The recall cutoff that fits the model. See `Embedder`. */
  readonly minSimilarity?: number;
};

const responseSchema = z.object({
  data: z.array(
    z.object({ index: z.number().int(), embedding: z.array(z.number()) }),
  ),
});

/** An embedder for any API that speaks OpenAI's `/embeddings`. */
export function openAICompatibleEmbedder(
  options: OpenAICompatibleEmbedderOptions,
): Embedder {
  const client = createClient(options);
  const dims = options.dims ?? KNOWN_DIMS[options.model];
  const { minSimilarity } = options;

  const request = async (input: readonly string[]): Promise<number[][]> => {
    const body = await client.post(
      '/embeddings',
      { model: options.model, input },
      'embedder_failed',
    );
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success || parsed.data.data.length !== input.length) {
      throw new MemoryError(
        'embedder_failed',
        `${client.provider} /embeddings: unexpected response shape.`,
        { cause: parsed.error },
      );
    }
    return [...parsed.data.data]
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
  };

  return {
    id: `${client.provider}:${options.model}`,
    ...(dims === undefined ? {} : { dims }),
    ...(minSimilarity === undefined ? {} : { minSimilarity }),
    async embed(texts) {
      const vectors: number[][] = [];
      for (let start = 0; start < texts.length; start += BATCH_SIZE) {
        vectors.push(
          ...(await request(texts.slice(start, start + BATCH_SIZE))),
        );
      }
      return vectors;
    },
  };
}
