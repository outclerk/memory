import type { Memory } from '../memory.ts';

/** A memory with the vector it was found by. Never leaves the store. */
export type StoredMemory = Memory & { readonly embedding: readonly number[] };

export type ScoredMemory = {
  readonly memory: Memory;
  readonly similarity: number;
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

export type ForgetTarget =
  | { readonly id: string }
  | { readonly session: string }
  | { readonly scope: string };

/** The writes allowed inside one `Store.write`, all confined to its scope. */
export type StoreWriter = {
  seen(operationId: string): Promise<boolean>;
  markSeen(operationId: string): Promise<void>;
  insert(memory: StoredMemory): Promise<void>;
  invalidate(change: Invalidation): Promise<void>;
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
  get(id: string): Promise<Memory | undefined>;
  /** Every version of the memory `id` belongs to, oldest first. */
  versions(id: string): Promise<Memory[]>;
  /** Hard delete. Returns how many versions were removed. */
  forget(target: ForgetTarget): Promise<number>;
  close(): Promise<void>;
};
