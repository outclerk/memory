import { MemoryError, type MemoryErrorCode } from '../../error.ts';

const OPENAI_BASE_URL = 'https://api.openai.com/v1';
/** Most of an error body worth keeping in a message. */
const MAX_ERROR_DETAIL = 500;

export type ClientOptions = {
  /** Default: `OPENAI_API_KEY`. */
  readonly apiKey?: string;
  /** Any OpenAI-compatible API. Default: OpenAI's. */
  readonly baseURL?: string;
  /** Names the provider in ids and errors. Default: `openai`. */
  readonly provider?: string;
  readonly fetch?: typeof fetch;
};

export type Client = {
  readonly provider: string;
  /** POSTs JSON to `path` and returns the parsed body. */
  post(
    path: string,
    body: unknown,
    failCode: MemoryErrorCode,
  ): Promise<unknown>;
};

/** One authenticated connection to an OpenAI-compatible API. */
export function createClient(options: ClientOptions): Client {
  const provider = options.provider ?? 'openai';
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new MemoryError(
      'invalid_input',
      `No API key for ${provider}: pass apiKey, or set OPENAI_API_KEY.`,
    );
  }
  const base = (options.baseURL ?? OPENAI_BASE_URL).replace(/\/+$/, '');
  const send = options.fetch ?? fetch;

  return {
    provider,
    async post(path, body, failCode) {
      const fail = (message: string, cause?: unknown) =>
        new MemoryError(failCode, `${provider} ${path}: ${message}`, { cause });
      const response = await send(`${base}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }).catch((cause: unknown) => {
        throw fail('the request did not complete.', cause);
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw fail(
          `HTTP ${response.status}. ${detail.slice(0, MAX_ERROR_DETAIL)}`,
        );
      }
      return response.json().catch((cause: unknown) => {
        throw fail('the response was not JSON.', cause);
      });
    },
  };
}
