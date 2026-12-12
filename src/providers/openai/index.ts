import {
  type OpenAICompatibleEmbedderOptions,
  openAICompatibleEmbedder,
} from './embedder.ts';
import {
  type OpenAICompatibleExtractorOptions,
  openAICompatibleExtractor,
} from './extractor.ts';

export type { ClientOptions } from './client.ts';
export type { OpenAICompatibleEmbedderOptions } from './embedder.ts';
export type { OpenAICompatibleExtractorOptions } from './extractor.ts';

/** OpenAI, or any API that speaks its protocol (set `baseURL`). */
export const openAICompatible = {
  embedder: (options: OpenAICompatibleEmbedderOptions) =>
    openAICompatibleEmbedder(options),
  extractor: (options: OpenAICompatibleExtractorOptions) =>
    openAICompatibleExtractor(options),
};
