import {
  createMemory,
  type MemoryClient,
  type MemoryOptions,
} from './create.ts';
import { MemoryError } from './error.ts';
import { novita } from './providers/novita/index.ts';
import { openAICompatible } from './providers/openai/index.ts';

type Env = Readonly<Record<string, string | undefined>>;
type Providers = Pick<MemoryOptions, 'embedder' | 'extractor'>;

const OPENAI_DEFAULTS = {
  embedding: 'text-embedding-3-small',
  extraction: 'gpt-5-mini',
} as const;

const PROVIDERS: Readonly<Record<string, (env: Env) => Providers>> = {
  openai: (env) => ({
    embedder: openAICompatible.embedder({
      model: env.MEMORY_EMBEDDING_MODEL ?? OPENAI_DEFAULTS.embedding,
      ...baseURL(env),
    }),
    extractor: openAICompatible.extractor({
      model: env.MEMORY_EXTRACTION_MODEL ?? OPENAI_DEFAULTS.extraction,
      ...baseURL(env),
    }),
  }),
  novita: (env) => ({
    embedder: novita.embedder(model(env.MEMORY_EMBEDDING_MODEL)),
    extractor: novita.extractor(model(env.MEMORY_EXTRACTION_MODEL)),
  }),
};

const model = (value: string | undefined) => (value ? { model: value } : {});
const baseURL = (env: Env) =>
  env.OPENAI_BASE_URL ? { baseURL: env.OPENAI_BASE_URL } : {};

/**
 * A memory configured from the environment alone:
 *
 * - `DATABASE_URL`: Postgres with pgvector. Required.
 * - `MEMORY_PROVIDER`: `openai` or `novita`. Default: whichever has a key,
 *   `OPENAI_API_KEY` first, then `NOVITA_API_KEY`.
 * - `MEMORY_EMBEDDING_MODEL`, `MEMORY_EXTRACTION_MODEL`: optional overrides.
 * - `MEMORY_MIGRATE`: `auto` (default) or `manual`.
 */
export function memoryFromEnv(env: Env = process.env): MemoryClient {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new MemoryError(
      'invalid_input',
      'Set DATABASE_URL to a Postgres with pgvector.',
    );
  }
  const name = env.MEMORY_PROVIDER ?? defaultProvider(env);
  const providers = PROVIDERS[name];
  if (!providers) {
    throw new MemoryError(
      'invalid_input',
      `MEMORY_PROVIDER "${name}" is not one of: ${Object.keys(PROVIDERS).join(', ')}.`,
    );
  }
  const migrate = env.MEMORY_MIGRATE === 'manual' ? 'manual' : 'auto';
  return createMemory({ databaseUrl, migrate, ...providers(env) });
}

function defaultProvider(env: Env): string {
  if (env.OPENAI_API_KEY) return 'openai';
  if (env.NOVITA_API_KEY) return 'novita';
  throw new MemoryError(
    'invalid_input',
    'Set OPENAI_API_KEY or NOVITA_API_KEY, or choose with MEMORY_PROVIDER.',
  );
}
