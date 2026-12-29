import type { Episode, Outcome } from '../episode.ts';
import type { Memory } from '../memory.ts';

/** A memory with the vector it was found by. Never leaves the store. */
export type StoredMemory = Memory & { readonly embedding: readonly number[] };

export type ScoredMemory = {
  readonly memory: Memory;
  readonly similarity: number;
};

/** An episode with the vector of its summary. Never leaves the store. */
export type StoredEpisode = Episode & {
  readonly embedding: readonly number[];
};

export type ScoredEpisode = {
  readonly episode: Episode;
  readonly similarity: number;
};

export type EpisodeSearch = {
  readonly scope: string;
  readonly embedding: readonly number[];
  readonly limit: number;
  /** Only these sessions. Omitted: every session in the scope. */
  readonly sessions?: readonly string[];
  /** Episode ids to leave out, such as runs the caller already has. */
  readonly exclude?: readonly string[];
};

export type SearchQuery = {
  readonly scope: string;
  readonly embedding: readonly number[];
  readonly limit: number;
  /** What was valid at this moment. Omitted: what is valid now. */
  readonly asOf?: Date;
};

export type Invalidation = {
  readonly id: string;
  readonly at: Date;
  /** The operationId of the write doing it. */
  readonly by: string;
};

/**
 * What to delete. An id or a session with a `scope` takes only what is in
 * that scope, and a store must honor it: without it, a session's name is
 * matched in every scope.
 */
export type ForgetTarget =
  | { readonly id: string; readonly scope?: string }
  | { readonly session: string; readonly scope?: string }
  | { readonly scope: string };

export type EpisodeQuery = {
  readonly scope: string;
  readonly session?: string;
  /** At or after this moment. */
  readonly since?: Date;
  /** Only episodes with this outcome. */
  readonly result?: Outcome['result'];
  /** Only the latest this many, still oldest first. */
  readonly last?: number;
};

/** The writes allowed inside one `Store.write`, all confined to its scope. */
export type StoreWriter = {
  seen(operationId: string): Promise<boolean>;
  markSeen(operationId: string): Promise<void>;
  insert(memory: StoredMemory): Promise<void>;
  invalidate(change: Invalidation): Promise<void>;
  /** Refuses an id already taken, in any scope, with conflict. */
  insertEpisode(episode: StoredEpisode): Promise<void>;
};

export type ReembedTarget = {
  readonly embedderId: string;
  readonly dims: number;
};

/** What a reembed moves: memories, and the summaries of episodes. */
export type ReembedKind = 'memory' | 'episode';

export type PendingText = {
  readonly kind: ReembedKind;
  readonly id: string;
  readonly text: string;
};

export type ReembeddedVector = {
  readonly kind: ReembedKind;
  readonly id: string;
  readonly embedding: readonly number[];
};

/**
 * Moving every memory to a new embedder while the store stays in use. New
 * vectors fill a second set beside the old; search keeps using the old set
 * until `finish` swaps them in one step.
 */
export type StoreReembed = {
  /** Starts, or resumes the same move. Refuses a different target. */
  begin(target: ReembedTarget): Promise<void>;
  /**
   * Memories, then episodes that have a vector, with no new vector yet,
   * oldest first. An episode stored without one stays without one.
   */
  pending(limit: number): Promise<PendingText[]>;
  fill(vectors: readonly ReembeddedVector[]): Promise<void>;
  /**
   * Swaps in the new vectors when none are missing. False when some still
   * are: memories written during the move. Fill those, then finish again.
   */
  finish(): Promise<boolean>;
};

/**
 * Where memories live. The in-memory store and the Postgres store both
 * implement this, so the same tests can hold them to the same rules.
 */
export type Store = {
  /**
   * Runs `work` with writes to one scope. Writes to the same scope wait for
   * each other. Everything `work` wrote is kept if it resolves, and nothing
   * if it throws.
   */
  write<T>(scope: string, work: (tx: StoreWriter) => Promise<T>): Promise<T>;
  search(query: SearchQuery): Promise<ScoredMemory[]>;
  /** Memories valid at `asOf` (default now), oldest first. */
  valid(scope: string, asOf?: Date): Promise<Memory[]>;
  /** Valid pinned memories, oldest first. */
  pinned(scope: string): Promise<Memory[]>;
  get(id: string): Promise<Memory | undefined>;
  /** Every version of the memory `id` belongs to, oldest first. */
  versions(id: string): Promise<Memory[]>;
  episode(id: string): Promise<Episode | undefined>;
  /** Oldest first. */
  episodes(query: EpisodeQuery): Promise<Episode[]>;
  /** Episodes closest in meaning, best first. One without a vector is never found. */
  searchEpisodes(query: EpisodeSearch): Promise<ScoredEpisode[]>;
  /**
   * Hard delete. A session or scope takes its episodes too. Returns how
   * many memory versions were removed.
   */
  forget(target: ForgetTarget): Promise<number>;
  readonly reembed: StoreReembed;
  close(): Promise<void>;
};
