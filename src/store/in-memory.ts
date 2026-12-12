import { assertDims, cosineSimilarity } from '../embedding/embedder.ts';
import { MemoryError } from '../error.ts';
import { isValidAt, type Memory, versionChain } from '../memory.ts';
import type {
  ForgetTarget,
  Invalidation,
  Store,
  StoredMemory,
  StoreWriter,
} from './contract.ts';
import { createScopeLock } from './scope-lock.ts';

type State = {
  readonly memories: ReadonlyMap<string, StoredMemory>;
  readonly operations: ReadonlySet<string>;
};

type Draft = {
  readonly writer: StoreWriter;
  commit(state: State): State;
};

const toMemory = ({ embedding: _, ...memory }: StoredMemory): Memory => memory;

/**
 * A store held in this process, for tests and examples. Same rules as the
 * Postgres store; nothing survives a restart.
 */
export function createInMemoryStore({ dims }: { dims: number }): Store {
  let state: State = { memories: new Map(), operations: new Set() };
  let closed = false;
  const lock = createScopeLock();
  const ensureOpen = () => {
    if (closed) throw new MemoryError('closed', 'The memory store is closed.');
  };
  const inScope = (scope: string, asOf?: Date) =>
    [...state.memories.values()].filter(
      (m) => m.scope === scope && isValidAt(m, asOf),
    );

  return {
    async write(scope, work) {
      ensureOpen();
      return lock(scope, async () => {
        const draft = createDraft(scope, dims, () => state);
        const result = await work(draft.writer);
        state = draft.commit(state);
        return result;
      });
    },
    async search({ scope, embedding, limit, asOf }) {
      ensureOpen();
      assertDims(embedding, dims);
      return inScope(scope, asOf)
        .map((m) => ({
          memory: toMemory(m),
          similarity: cosineSimilarity(embedding, m.embedding),
        }))
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, limit);
    },
    async valid(scope, asOf) {
      ensureOpen();
      return inScope(scope, asOf).map(toMemory);
    },
    async get(id) {
      ensureOpen();
      const found = state.memories.get(id);
      return found && toMemory(found);
    },
    async versions(id) {
      ensureOpen();
      return versionChain(state.memories, id).map(toMemory);
    },
    async forget(target) {
      ensureOpen();
      const doomed = new Set(forgetIds(state.memories, target));
      const memories = new Map(
        [...state.memories].filter(([id]) => !doomed.has(id)),
      );
      state = { ...state, memories };
      return doomed.size;
    },
    async close() {
      closed = true;
    },
  };
}

function forgetIds(
  memories: ReadonlyMap<string, StoredMemory>,
  target: ForgetTarget,
): string[] {
  if ('id' in target) return versionChain(memories, target.id).map((m) => m.id);
  const all = [...memories.values()];
  const matches =
    'session' in target
      ? all.filter((m) => m.source.session === target.session)
      : all.filter((m) => m.scope === target.scope);
  return matches.map((m) => m.id);
}

/** Collects one write's changes apart from the store, to apply all or none. */
function createDraft(scope: string, dims: number, current: () => State): Draft {
  const changed = new Map<string, StoredMemory>();
  const operations = new Set<string>();
  const lookup = (id: string) => changed.get(id) ?? current().memories.get(id);

  const writer: StoreWriter = {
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
      assertDims(memory.embedding, dims);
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
      memories: new Map([...state.memories, ...changed]),
      operations: new Set([...state.operations, ...operations]),
    }),
  };
}
