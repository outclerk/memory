import { renderMemories } from '../render.ts';
import { assertLimit } from './limit.ts';
import {
  DEFAULT_RECALL_LIMIT,
  type ReadContext,
  type RecallInput,
  recall,
} from './recall.ts';

/** `limit` counts the relevant memories. Pinned ones are always included. */
export type RecallTextInput = Pick<RecallInput, 'scope' | 'query' | 'limit'>;

/**
 * What a prompt needs from memory, as text: the scope's pinned memories, then
 * the ones relevant to `query`, each once. Empty when there are none.
 */
export async function recallText(
  context: ReadContext,
  { scope, query, limit = DEFAULT_RECALL_LIMIT }: RecallTextInput,
): Promise<string> {
  assertLimit(limit);
  const pinned = await context.store.pinned(scope);
  const pinnedIds = new Set(pinned.map((m) => m.id));
  // Room for every pinned memory, so they cannot crowd out relevant ones.
  const hits = await recall(context, {
    scope,
    query,
    limit: limit + pinned.length,
  });
  const relevant = hits
    .map((hit) => hit.memory)
    .filter((m) => !pinnedIds.has(m.id))
    .slice(0, limit);
  return renderMemories([...pinned, ...relevant]);
}
