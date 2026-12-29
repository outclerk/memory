import { forget } from './admin/forget.ts';
import { type ReembedOptions, reembed } from './admin/reembed.ts';
import type { Embedder } from './embedding/embedder.ts';
import type { Episode } from './episode.ts';
import { MemoryError } from './error.ts';
import type { Extractor } from './extraction/extractor.ts';
import type { Memory } from './memory.ts';
import {
  type EpisodeRecallInput,
  episode,
  recallEpisodes,
} from './reads/episodes.ts';
import { history } from './reads/history.ts';
import { type RecallInput, recall } from './reads/recall.ts';
import { type RecallTextInput, recallText } from './reads/text.ts';
import { type ScopedMemory, scopedMemory } from './scoped.ts';
import type {
  EpisodeQuery,
  ForgetTarget,
  ScoredEpisode,
  ScoredMemory,
  Store,
} from './store/contract.ts';
import { openPostgresStore } from './store/postgres/store.ts';
import {
  type CaptureInput,
  type CaptureResult,
  capture,
} from './writes/capture.ts';
import type { CommitResult } from './writes/commit.ts';
import { type PinInput, pin } from './writes/pin.ts';
import { type RewriteInput, rewrite } from './writes/rewrite.ts';
import { type SaveInput, save } from './writes/save.ts';

export type MemoryOptions = {
  readonly embedder: Embedder;
  /** Needed by `capture`. Without one, only direct saves are possible. */
  readonly extractor?: Extractor;
  /** Where memories live: a Postgres URL, or a store you opened yourself. */
  readonly databaseUrl?: string;
  readonly store?: Store;
  /** For `databaseUrl`. Default `auto`: create missing tables on first use. */
  readonly migrate?: 'auto' | 'manual';
  /** For `databaseUrl`: a Postgres schema of its own. Default `public`. */
  readonly schema?: string;
  readonly duplicateSimilarity?: number;
  /** Characters of pinned text a scope may hold. Default 2,000. */
  readonly pinnedBudgetChars?: number;
  /** The recall cutoff. Default: the embedder's own, or 0.5. */
  readonly minSimilarity?: number;
  readonly maxTurns?: number;
  readonly knownLimit?: number;
};

/**
 * Every call, across every scope. An id or session is taken at its word, so
 * use `scope` for anything a user or a model can name.
 */
export type MemoryClient = {
  /** The same memory, held to one scope. */
  scope(scope: string): ScopedMemory;
  capture(input: CaptureInput): Promise<CaptureResult>;
  save(input: SaveInput): Promise<CommitResult>;
  rewrite(input: RewriteInput): Promise<CommitResult>;
  /** Pins or unpins a memory, as a new version. */
  pin(input: PinInput): Promise<CommitResult>;
  /** A scope's pinned memories, for every prompt. Oldest first. */
  pinned(scope: string): Promise<Memory[]>;
  recall(input: RecallInput): Promise<ScoredMemory[]>;
  /** Pinned and relevant memories, ready for a prompt. Empty when none. */
  recallText(input: RecallTextInput): Promise<string>;
  history(id: string, scope?: string): Promise<Memory[]>;
  /** One captured run, with its latest outcome. */
  episode(id: string, scope?: string): Promise<Episode | undefined>;
  /** Captured runs of a scope, oldest first. */
  episodes(query: EpisodeQuery): Promise<Episode[]>;
  /** Captured runs closest in meaning to a query, best first. */
  recallEpisodes(input: EpisodeRecallInput): Promise<ScoredEpisode[]>;
  forget(target: ForgetTarget): Promise<number>;
  /** Moves every memory to `embedder`, then uses it for everything after. */
  reembed(options: ReembedOptions): Promise<void>;
  /** Creates missing tables now, instead of on first use. */
  migrate(): Promise<void>;
  close(): Promise<void>;
};

/**
 * The memory library, ready to use. Connects on first use, so creating it
 * never fails on a database that is still starting.
 */
export function createMemory(options: MemoryOptions): MemoryClient {
  if (!options.store && !options.databaseUrl) {
    throw new MemoryError('invalid_input', 'Pass databaseUrl or store.');
  }
  let embedder = options.embedder;
  let opening: Promise<Store> | undefined;
  const store = (): Promise<Store> => {
    opening ??= open(options, embedder).catch((error: unknown) => {
      opening = undefined; // the next call tries again
      throw error;
    });
    return opening;
  };
  const context = async () => ({ ...options, store: await store(), embedder });

  const client: MemoryClient = {
    scope: (scope) => scopedMemory(client, scope),
    capture: async (input) => {
      const { extractor } = options;
      if (!extractor) {
        throw new MemoryError('invalid_input', 'capture needs an extractor.');
      }
      return capture({ ...(await context()), extractor }, input);
    },
    save: async (input) => save(await context(), input),
    rewrite: async (input) => rewrite(await context(), input),
    pin: async (input) => pin(await context(), input),
    pinned: async (scope) => (await store()).pinned(scope),
    recall: async (input) => recall(await context(), input),
    recallText: async (input) => recallText(await context(), input),
    history: async (id, scope) => history(await store(), id, scope),
    episode: async (id, scope) => episode(await store(), id, scope),
    episodes: async (query) => (await store()).episodes(query),
    recallEpisodes: async (input) => recallEpisodes(await context(), input),
    forget: async (target) => forget(await store(), target),
    reembed: async (reembedOptions) => {
      await reembed(await store(), reembedOptions);
      embedder = reembedOptions.embedder;
    },
    migrate: async () => {
      if (options.store || options.migrate !== 'manual') {
        await store();
        return;
      }
      const url = options.databaseUrl ?? '';
      const schema = options.schema ? { schema: options.schema } : {};
      await (
        await openPostgresStore({ databaseUrl: url, embedder, ...schema })
      ).close();
    },
    close: async () => {
      const current = opening;
      opening = undefined;
      if (current) await (await current).close();
    },
  };
  return client;
}

function open(options: MemoryOptions, embedder: Embedder): Promise<Store> {
  if (options.store) return Promise.resolve(options.store);
  return openPostgresStore({
    databaseUrl: options.databaseUrl ?? '',
    embedder,
    ...(options.migrate ? { migrate: options.migrate } : {}),
    ...(options.schema ? { schema: options.schema } : {}),
  });
}
