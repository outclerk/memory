import type { Embedder } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import { openAICompatibleEmbedder } from '../openai/embedder.ts';

const NOVITA_BASE_URL = 'https://api.novita.ai/openai/v1';
const DEFAULT_MODEL = 'baai/bge-m3';

/** Checked 2026-12-11 with one call: bge-m3 returns 1,024 dimensions. */
const KNOWN_DIMS: Readonly<Record<string, number>> = {
  'baai/bge-m3': 1024,
};

export type NovitaEmbedderOptions = {
  /** Default: `baai/bge-m3`, the one embedding model Novita documents. */
  readonly model?: string;
  /** Default: `NOVITA_API_KEY`. */
  readonly apiKey?: string;
  readonly fetch?: typeof fetch;
};

/** Novita's embeddings, through its OpenAI-compatible API. */
export function novitaEmbedder(options: NovitaEmbedderOptions = {}): Embedder {
  const model = options.model ?? DEFAULT_MODEL;
  const apiKey = options.apiKey ?? process.env.NOVITA_API_KEY;
  if (!apiKey) {
    throw new MemoryError(
      'invalid_input',
      'No API key for novita: pass apiKey, or set NOVITA_API_KEY.',
    );
  }
  const dims = KNOWN_DIMS[model];
  return openAICompatibleEmbedder({
    model,
    apiKey,
    baseURL: NOVITA_BASE_URL,
    provider: 'novita',
    ...(dims === undefined ? {} : { dims }),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}
