import { assertDims } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import type { Invalidation, StoredMemory, StoreWriter } from '../contract.ts';
import { createEpisodeDraft } from '../episodes.ts';
import type { State } from './state.ts';

type Draft = {
  readonly writer: StoreWriter;
  commit(state: State): State;
};

/** Collects one write's changes apart from the store, to apply all or none. */
export function createDraft(scope: string, current: () => State): Draft {
  const changed = new Map<string, StoredMemory>();
  const operations = new Set<string>();
  const lookup = (id: string) => changed.get(id) ?? current().memories.get(id);
  const episodes = createEpisodeDraft(scope, current);

  const writer: StoreWriter = {
    ...episodes.writer,
    async seen(operationId) {
      return (
        operations.has(operationId) || current().operations.has(operationId)
      );
    },
    async markSeen(operationId) {
      operations.add(operationId);
    },
    async insert(memory) {
      if (memory.scope !== scope) {
        throw new MemoryError(
          'invalid_input',
          `Memory ${memory.id} is in scope "${memory.scope}", not "${scope}".`,
        );
      }
      assertDims(memory.embedding, current().dims);
      if (lookup(memory.id)) {
        throw new MemoryError(
          'conflict',
          `Memory ${memory.id} already exists.`,
        );
      }
      changed.set(memory.id, Object.freeze({ ...memory }));
    },
    async invalidate({ id, at, by }: Invalidation) {
      const target = lookup(id);
      if (!target || target.scope !== scope) {
        throw new MemoryError(
          'not_found',
          `No memory ${id} in scope "${scope}".`,
        );
      }
      if (target.invalidAt) {
        throw new MemoryError('conflict', `Memory ${id} is already invalid.`);
      }
      changed.set(
        id,
        Object.freeze({ ...target, invalidAt: at, invalidatedBy: by }),
      );
    },
  };

  return {
    writer,
    commit: (state) => ({
      ...state,
      ...episodes.commit(state),
      memories: new Map([...state.memories, ...changed]),
      operations: new Set([...state.operations, ...operations]),
    }),
  };
}
