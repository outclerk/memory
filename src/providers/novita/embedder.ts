import type { Embedder } from '../../embedding/embedder.ts';
import { openAICompatibleEmbedder } from '../openai/embedder.ts';
import { type NovitaOptions, novitaClientOptions } from './options.ts';

const DEFAULT_MODEL = 'baai/bge-m3';

/** Checked 2026-12-11 with one call: bge-m3 returns 1,024 dimensions. */
const KNOWN_DIMS: Readonly<Record<string, number>> = {
  'baai/bge-m3': 1024,
};

/** Novita's embeddings. Default `baai/bge-m3`, the one model it documents. */
export function novitaEmbedder(options: NovitaOptions = {}): Embedder {
  const model = options.model ?? DEFAULT_MODEL;
  const dims = KNOWN_DIMS[model];
  return openAICompatibleEmbedder({
    ...novitaClientOptions(options),
    model,
    ...(dims === undefined ? {} : { dims }),
  });
}
