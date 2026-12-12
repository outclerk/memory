import type { Embedder } from '../embedding/embedder.ts';
import { MemoryError } from '../error.ts';
import type { MemorySource } from '../memory.ts';
import type { ScoredMemory, Store } from '../store/contract.ts';

export const DEFAULT_RECALL_LIMIT = 8;
/**
 * Below this, a memory is unrelated. Measured 2026-12-11 with bge-m3:
 * related questions scored 0.55 to 0.72, unrelated ones 0.42 at best.
 */
export const DEFAULT_MIN_SIMILARITY = 0.5;
/** How much a preferred source counts for, in similarity points. */
const PREFER_BOOST = 0.05;
/** Candidates fetched per result, so reranking has room to work. */
const OVERSAMPLE = 3;

export type ReadContext = {
  readonly store: Store;
  readonly embedder: Embedder;
  readonly minSimilarity?: number;
};

export type RecallInput = {
  readonly scope: string;
  readonly query: string;
  readonly limit?: number;
  /** What was true at this moment. Omitted: what is true now. */
  readonly asOf?: Date;
  /**
   * Which source wins a near tie. Default `direct`: what the agent chose to
   * save outranks what was extracted. `none` ranks by similarity alone.
   */
  readonly prefer?: MemorySource['by'] | 'none';
};

/** The valid memories closest in meaning to `query`, best first. */
export async function recall(
  context: ReadContext,
  {
    scope,
    query,
    limit = DEFAULT_RECALL_LIMIT,
    asOf,
    prefer = 'direct',
  }: RecallInput,
): Promise<ScoredMemory[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new MemoryError(
      'invalid_input',
      `limit must be a positive whole number, got ${limit}.`,
    );
  }
  if (query.trim() === '') return [];
  const [embedding] = await context.embedder.embed([query]);
  if (!embedding) {
    throw new MemoryError(
      'embedder_failed',
      `Embedder ${context.embedder.id} returned no vector.`,
    );
  }
  const candidates = await context.store.search({
    scope,
    embedding,
    limit: limit * OVERSAMPLE,
    ...(asOf ? { asOf } : {}),
  });
  const floor = context.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
  const rank = (hit: ScoredMemory) =>
    hit.similarity + (hit.memory.source.by === prefer ? PREFER_BOOST : 0);
  return candidates
    .filter((hit) => hit.similarity >= floor)
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, limit);
}
