import { MemoryError } from '../../error.ts';
import type { ClientOptions } from '../openai/client.ts';

const NOVITA_BASE_URL = 'https://api.novita.ai/openai/v1';

export type NovitaOptions = {
  readonly model?: string;
  /** Default: `NOVITA_API_KEY`. */
  readonly apiKey?: string;
  readonly fetch?: typeof fetch;
};

/** Novita speaks OpenAI's protocol at its own URL, with its own key. */
export function novitaClientOptions(options: NovitaOptions): ClientOptions {
  const apiKey = options.apiKey ?? process.env.NOVITA_API_KEY;
  if (!apiKey) {
    throw new MemoryError(
      'invalid_input',
      'No API key for novita: pass apiKey, or set NOVITA_API_KEY.',
    );
  }
  return {
    apiKey,
    baseURL: NOVITA_BASE_URL,
    provider: 'novita',
    ...(options.fetch ? { fetch: options.fetch } : {}),
  };
}
