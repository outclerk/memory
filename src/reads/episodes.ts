import type { Episode } from '../episode.ts';
import { MemoryError } from '../error.ts';
import { isInScope } from '../memory.ts';
import type { ScoredEpisode, Store } from '../store/contract.ts';
import { similarityFloor } from './floor.ts';
import { assertLimit } from './limit.ts';
import type { ReadContext } from './recall.ts';

export const DEFAULT_EPISODE_LIMIT = 3;

export type EpisodeRecallInput = {
  readonly scope: string;
  readonly query: string;
  readonly limit?: number;
  /** Only runs in these sessions. Omitted: every session in the scope. */
  readonly sessions?: readonly string[];
  /** Runs to leave out, such as the ones already in the caller's context. */
  readonly exclude?: readonly string[];
};

/** The run `id`. With `scope`, a run of another scope is not found. */
export async function episode(
  store: Store,
  id: string,
  scope?: string,
): Promise<Episode | undefined> {
  const found = await store.episode(id);
  return found && isInScope(found, scope) ? found : undefined;
}

/**
 * Past runs closest in meaning to `query`, best first, found by their
 * summaries. A run captured before summaries were embedded is never found.
 */
export async function recallEpisodes(
  context: ReadContext,
  {
    scope,
    query,
    limit = DEFAULT_EPISODE_LIMIT,
    sessions,
    exclude,
  }: EpisodeRecallInput,
): Promise<ScoredEpisode[]> {
  assertLimit(limit);
  if (query.trim() === '') return [];
  const [embedding] = await context.embedder.embed([query]);
  if (!embedding) {
    throw new MemoryError(
      'embedder_failed',
      `Embedder ${context.embedder.id} returned no vector.`,
    );
  }
  const hits = await context.store.searchEpisodes({
    scope,
    embedding,
    limit,
    ...(sessions ? { sessions } : {}),
    ...(exclude ? { exclude } : {}),
  });
  const floor = similarityFloor(context);
  return hits.filter((hit) => hit.similarity >= floor);
}
