import { novitaEmbedder } from './embedder.ts';
import { novitaExtractor } from './extractor.ts';
import type { NovitaOptions } from './options.ts';

export type { NovitaOptions } from './options.ts';

export const novita = {
  embedder: (options?: NovitaOptions) => novitaEmbedder(options),
  extractor: (options?: NovitaOptions) => novitaExtractor(options),
};
