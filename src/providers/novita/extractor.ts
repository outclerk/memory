import type { Extractor } from '../../extraction/extractor.ts';
import { openAICompatibleExtractor } from '../openai/extractor.ts';
import { type NovitaOptions, novitaClientOptions } from './options.ts';

/** The chat model the harness runs on Novita. */
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash';

/**
 * Novita's chat models. Asks for a JSON object rather than a strict schema,
 * which not every model there supports; `extract` validates the shape.
 */
export function novitaExtractor(options: NovitaOptions = {}): Extractor {
  return openAICompatibleExtractor({
    ...novitaClientOptions(options),
    model: options.model ?? DEFAULT_MODEL,
    responseFormat: 'json_object',
  });
}
