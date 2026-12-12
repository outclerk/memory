import { z } from 'zod';
import type { Embedder } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';

const OPENAI_BASE_URL = 'https://api.openai.com/v1';
/** Inputs per request. OpenAI accepts 2,048; smaller keeps bodies modest. */
const BATCH_SIZE = 128;

/** Sizes of the models we know, so opening a store needs no probe call. */
const KNOWN_DIMS: Readonly<Record<string, number>> = {
  'text-embedding-3-small': 1536,
  'text-embedding-3-large': 3072,
  'text-embedding-ada-002': 1536,
};

export type OpenAICompatibleEmbedderOptions = {
  readonly model: string;
  /** Default: `OPENAI_API_KEY`. */
  readonly apiKey?: string;
  /** Any OpenAI-compatible API. Default: OpenAI's. */
  readonly baseURL?: string;
  /** The model's vector size. Omitted: known models, else probed on open. */
  readonly dims?: number;
  /** Names the provider in the embedder id. Default: `openai`. */
  readonly provider?: string;
  readonly fetch?: typeof fetch;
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
  const provider = options.provider ?? 'openai';
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new MemoryError(
      'invalid_input',
      `No API key for ${provider}: pass apiKey, or set OPENAI_API_KEY.`,
    );
  }
  const dims = options.dims ?? KNOWN_DIMS[options.model];
  const request = createRequest({ ...options, apiKey, provider });
  return {
    id: `${provider}:${options.model}`,
    ...(dims === undefined ? {} : { dims }),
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

type RequestOptions = OpenAICompatibleEmbedderOptions & {
  readonly apiKey: string;
  readonly provider: string;
};

function createRequest(options: RequestOptions) {
  const url = `${(options.baseURL ?? OPENAI_BASE_URL).replace(/\/+$/, '')}/embeddings`;
  const send = options.fetch ?? fetch;
  const fail = (message: string, cause?: unknown) =>
    new MemoryError(
      'embedder_failed',
      `${options.provider} embeddings: ${message}`,
      {
        cause,
      },
    );

  return async (input: readonly string[]): Promise<number[][]> => {
    const response = await send(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: options.model, input }),
    }).catch((cause: unknown) => {
      throw fail('the request did not complete.', cause);
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw fail(`HTTP ${response.status}. ${detail.slice(0, 500)}`);
    }
    const parsed = responseSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.data.length !== input.length) {
      throw fail('unexpected response shape.', parsed.error);
    }
    return [...parsed.data.data]
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
  };
}
