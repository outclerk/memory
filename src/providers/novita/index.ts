import { type NovitaEmbedderOptions, novitaEmbedder } from './embedder.ts';

export type { NovitaEmbedderOptions } from './embedder.ts';

export const novita = {
  embedder: (options?: NovitaEmbedderOptions) => novitaEmbedder(options),
};
