import {
  type OpenAICompatibleEmbedderOptions,
  openAICompatibleEmbedder,
} from './embedder.ts';

export type { OpenAICompatibleEmbedderOptions } from './embedder.ts';

/** OpenAI, or any API that speaks its protocol (set `baseURL`). */
export const openAICompatible = {
  embedder: (options: OpenAICompatibleEmbedderOptions) =>
    openAICompatibleEmbedder(options),
};
