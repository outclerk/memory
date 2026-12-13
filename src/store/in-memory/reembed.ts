import { assertDims } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import type { PendingText, StoreReembed } from '../contract.ts';
import { type Move, moveKey, type State } from './state.ts';

/**
 * Reembed in memory: new vectors wait in the move, keyed by kind and id,
 * and replace the old ones in one step when none is missing. Episodes move
 * with the memories; one stored without a vector stays without one.
 */

/** Every text a move must cover, memories first. */
function toMove(state: State): PendingText[] {
  const memories = [...state.memories.values()].map(({ id, text }) => ({
    kind: 'memory' as const,
    id,
    text,
  }));
  const episodes = [...state.episodes.values()]
    .filter(({ id }) => state.episodeVectors.has(id))
    .map(({ id, summary }) => ({
      kind: 'episode' as const,
      id,
      text: summary,
    }));
  return [...memories, ...episodes];
}

const isKnown = (
  state: State,
  { kind, id }: Pick<PendingText, 'kind' | 'id'>,
) =>
  kind === 'memory' ? state.memories.has(id) : state.episodeVectors.has(id);

export function createReembed(
  read: () => State,
  replace: (next: State) => void,
): StoreReembed {
  const currentMove = (): Move => {
    const { move } = read();
    if (!move) throw new MemoryError('conflict', 'No reembed in progress.');
    return move;
  };
  return {
    async begin(target) {
      const { move } = read();
      if (!move) {
        replace({ ...read(), move: { target, vectors: new Map() } });
        return;
      }
      if (
        move.target.embedderId !== target.embedderId ||
        move.target.dims !== target.dims
      ) {
        throw new MemoryError(
          'conflict',
          `A reembed to ${move.target.embedderId} is already in progress.`,
        );
      }
    },
    async pending(limit) {
      const { vectors } = currentMove();
      return toMove(read())
        .filter((t) => !vectors.has(moveKey(t.kind, t.id)))
        .slice(0, limit);
    },
    async fill(filled) {
      const move = currentMove();
      for (const { embedding } of filled)
        assertDims(embedding, move.target.dims);
      const known = filled.filter((v) => isKnown(read(), v));
      const vectors = new Map([
        ...move.vectors,
        ...known.map((v) => [moveKey(v.kind, v.id), v.embedding] as const),
      ]);
      replace({ ...read(), move: { ...move, vectors } });
    },
    async finish() {
      const { target, vectors } = currentMove();
      const state = read();
      const missing = toMove(state).some(
        (t) => !vectors.has(moveKey(t.kind, t.id)),
      );
      if (missing) return false;
      const memories = new Map(
        [...state.memories].map(([id, m]) => [
          id,
          Object.freeze({
            ...m,
            embedding: vectors.get(moveKey('memory', id)) ?? m.embedding,
          }),
        ]),
      );
      const episodeVectors = new Map(
        [...state.episodeVectors].map(([id, old]) => [
          id,
          vectors.get(moveKey('episode', id)) ?? old,
        ]),
      );
      replace({
        ...state,
        dims: target.dims,
        memories,
        episodeVectors,
        move: undefined,
      });
      return true;
    },
  };
}
