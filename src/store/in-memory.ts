import { assertDims, cosineSimilarity } from '../embedding/embedder.ts';
import type { Episode } from '../episode.ts';
import { MemoryError } from '../error.ts';
import { isValidAt, type Memory, versionChain } from '../memory.ts';
import type {
  ForgetTarget,
  Invalidation,
  ReembedTarget,
  Store,
  StoredMemory,
  StoreReembed,
  StoreWriter,
} from './contract.ts';
import {
  createEpisodeDraft,
  forgottenEpisodes,
  matchesQuery,
} from './episodes.ts';
import { createScopeLock } from './scope-lock.ts';

type Move = {
  readonly target: ReembedTarget;
  readonly vectors: ReadonlyMap<string, readonly number[]>;
};

type State = {
  readonly dims: number;
  readonly memories: ReadonlyMap<string, StoredMemory>;
  readonly operations: ReadonlySet<string>;
  readonly episodes: ReadonlyMap<string, Episode>;
  readonly move?: Move;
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
  let state: State = {
    dims,
    memories: new Map(),
    operations: new Set(),
    episodes: new Map(),
  };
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
        const draft = createDraft(scope, () => state);
        const result = await work(draft.writer);
        state = draft.commit(state);
        return result;
      });
    },
    async search({ scope, embedding, limit, asOf }) {
      ensureOpen();
      assertDims(embedding, state.dims);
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
    async pinned(scope) {
      ensureOpen();
      return inScope(scope)
        .filter((m) => m.pinned)
        .map(toMemory);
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
    async episode(id) {
      ensureOpen();
      return state.episodes.get(id);
    },
    async episodes(query) {
      ensureOpen();
      const found = [...state.episodes.values()]
        .filter((e) => matchesQuery(e, query))
        .sort((a, b) => a.at.getTime() - b.at.getTime());
      return query.last === undefined ? found : found.slice(-query.last);
    },
    async forget(target) {
      ensureOpen();
      const doomed = new Set(forgetIds(state.memories, target));
      const gone = forgottenEpisodes(state.episodes.values(), target);
      state = {
        ...state,
        memories: new Map(
          [...state.memories].filter(([id]) => !doomed.has(id)),
        ),
        episodes: new Map([...state.episodes].filter(([id]) => !gone.has(id))),
      };
      return doomed.size;
    },
    reembed: createReembed(
      () => {
        ensureOpen();
        return state;
      },
      (next) => {
        state = next;
      },
    ),
    async close() {
      closed = true;
    },
  };
}

function createReembed(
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
      return [...read().memories.values()]
        .filter((m) => !vectors.has(m.id))
        .slice(0, limit)
        .map(({ id, text }) => ({ id, text }));
    },
    async fill(filled) {
      const move = currentMove();
      for (const { embedding } of filled)
        assertDims(embedding, move.target.dims);
      const known = filled.filter(({ id }) => read().memories.has(id));
      const vectors = new Map([
        ...move.vectors,
        ...known.map(({ id, embedding }) => [id, embedding] as const),
      ]);
      replace({ ...read(), move: { ...move, vectors } });
    },
    async finish() {
      const { target, vectors } = currentMove();
      const state = read();
      const missing = [...state.memories.keys()].some((id) => !vectors.has(id));
      if (missing) return false;
      const memories = new Map(
        [...state.memories].map(([id, m]) => [
          id,
          Object.freeze({ ...m, embedding: vectors.get(id) ?? m.embedding }),
        ]),
      );
      replace({ ...state, dims: target.dims, memories, move: undefined });
      return true;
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
function createDraft(scope: string, current: () => State): Draft {
  const changed = new Map<string, StoredMemory>();
  const operations = new Set<string>();
  const lookup = (id: string) => changed.get(id) ?? current().memories.get(id);
  const episodes = createEpisodeDraft(scope, () => current().episodes);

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
      episodes: episodes.commit(state.episodes),
      memories: new Map([...state.memories, ...changed]),
      operations: new Set([...state.operations, ...operations]),
    }),
  };
}
