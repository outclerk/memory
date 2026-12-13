import { assertDims, cosineSimilarity } from '../embedding/embedder.ts';
import { MemoryError } from '../error.ts';
import { isValidAt, type Memory, versionChain } from '../memory.ts';
import type { ForgetTarget, Store, StoredMemory } from './contract.ts';
import {
  forgottenEpisodes,
  matchesQuery,
  searchEpisodes,
  withoutEpisodes,
} from './episodes.ts';
import { createDraft } from './in-memory/draft.ts';
import { createReembed } from './in-memory/reembed.ts';
import type { State } from './in-memory/state.ts';
import { createScopeLock } from './scope-lock.ts';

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
    episodeVectors: new Map(),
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
    async searchEpisodes(query) {
      ensureOpen();
      assertDims(query.embedding, state.dims);
      return searchEpisodes(state, query);
    },
    async forget(target) {
      ensureOpen();
      const doomed = new Set(forgetIds(state.memories, target));
      const gone = forgottenEpisodes(state.episodes.values(), target);
      state = {
        ...state,
        ...withoutEpisodes(state, gone),
        memories: new Map(
          [...state.memories].filter(([id]) => !doomed.has(id)),
        ),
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
