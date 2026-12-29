import { createMemory as create } from './create.ts';
import { memoryFromEnv } from './env.ts';

/** `createMemory(options)`, or `createMemory.fromEnv()` for zero config. */
export const createMemory = Object.assign(create, { fromEnv: memoryFromEnv });

export type { ReembedOptions, ReembedProgress } from './admin/reembed.ts';
export type { MemoryClient, MemoryOptions } from './create.ts';
export type { Embedder } from './embedding/embedder.ts';
export type { Episode, Outcome } from './episode.ts';
export { MemoryError, type MemoryErrorCode } from './error.ts';
export {
  type ExtractInput,
  type ExtractResult,
  extract,
  type Rejection,
  type RejectionReason,
} from './extraction/extract.ts';
export type {
  Extraction,
  ExtractionAdd,
  ExtractionInvalidate,
  ExtractionRequest,
  Extractor,
} from './extraction/extractor.ts';
export {
  MEMORY_KINDS,
  type Memory,
  type MemoryKind,
  type MemorySource,
  type Turn,
  type TurnRange,
} from './memory.ts';
export type { EpisodeRecallInput } from './reads/episodes.ts';
export type { RecallInput } from './reads/recall.ts';
export type { RecallTextInput } from './reads/text.ts';
export { renderMemories } from './render.ts';
export type { RunInput, ScopedMemory, SessionMemory } from './scoped.ts';
export type {
  EpisodeQuery,
  EpisodeSearch,
  ForgetTarget,
  Invalidation,
  PendingText,
  ReembeddedVector,
  ReembedKind,
  ReembedTarget,
  ScoredEpisode,
  ScoredMemory,
  SearchQuery,
  Store,
  StoredEpisode,
  StoredMemory,
  StoreReembed,
  StoreWriter,
} from './store/contract.ts';
export { createInMemoryStore } from './store/in-memory.ts';
export { schemaSql } from './store/postgres/schema.ts';
export {
  openPostgresStore,
  type PostgresStoreOptions,
} from './store/postgres/store.ts';
export { vectorTypeFor } from './store/postgres/vector-type.ts';
export { DEFAULT_PINNED_BUDGET_CHARS } from './writes/budget.ts';
export type { CaptureInput, CaptureResult } from './writes/capture.ts';
export type { CommitResult } from './writes/commit.ts';
export type { PinInput } from './writes/pin.ts';
export type { RewriteInput } from './writes/rewrite.ts';
export type { SaveInput } from './writes/save.ts';
