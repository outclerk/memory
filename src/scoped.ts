import type { MemoryClient } from './create.ts';
import type { Episode } from './episode.ts';
import { MemoryError } from './error.ts';
import type { Memory } from './memory.ts';
import type { EpisodeRecallInput } from './reads/episodes.ts';
import type { RecallInput } from './reads/recall.ts';
import type { RecallTextInput } from './reads/text.ts';
import type {
  EpisodeQuery,
  ScoredEpisode,
  ScoredMemory,
} from './store/contract.ts';
import type { CaptureInput, CaptureResult } from './writes/capture.ts';
import { assertNonEmpty, type CommitResult } from './writes/commit.ts';
import type { PinInput } from './writes/pin.ts';
import type { RewriteInput } from './writes/rewrite.ts';
import type { SaveInput } from './writes/save.ts';

type InSession<T> = Omit<T, 'scope' | 'session'>;

export type RunInput = Omit<
  InSession<CaptureInput>,
  'episode' | 'operationId'
> & {
  /**
   * The app's id for the run, unique across scopes. It names the episode, and
   * capturing the same run again changes nothing.
   */
  readonly runId: string;
};

/** Writes to one scope, made from one session. */
export type SessionMemory = {
  capture(input: RunInput): Promise<CaptureResult>;
  save(input: InSession<SaveInput>): Promise<CommitResult>;
  rewrite(input: InSession<RewriteInput>): Promise<CommitResult>;
  pin(input: InSession<PinInput>): Promise<CommitResult>;
};

/**
 * One scope's memory. An id from another scope gets the same answer as an id
 * that does not exist.
 */
export type ScopedMemory = {
  /** Writes made from `session`. */
  session(session: string): SessionMemory;
  recall(input: Omit<RecallInput, 'scope'>): Promise<ScoredMemory[]>;
  /** Pinned and relevant memories, ready for a prompt. Empty when none. */
  recallText(input: Omit<RecallTextInput, 'scope'>): Promise<string>;
  /** Pinned memories, for every prompt. Oldest first. */
  pinned(): Promise<Memory[]>;
  history(id: string): Promise<Memory[]>;
  episode(id: string): Promise<Episode | undefined>;
  episodes(query?: Omit<EpisodeQuery, 'scope'>): Promise<Episode[]>;
  recallEpisodes(
    input: Omit<EpisodeRecallInput, 'scope'>,
  ): Promise<ScoredEpisode[]>;
  /** Hard delete of one memory, or of a session's part of this scope. */
  forget(
    target: { readonly id: string } | { readonly session: string },
  ): Promise<number>;
  /** Hard delete of everything in this scope. */
  forgetAll(): Promise<number>;
};

/** `memory`, held to one scope. `scope` goes last, so no input can change it. */
export function scopedMemory(
  memory: MemoryClient,
  scope: string,
): ScopedMemory {
  assertNonEmpty({ scope });
  return {
    session: (session) => sessionMemory(memory, scope, session),
    recall: (input) => memory.recall({ ...input, scope }),
    recallText: (input) => memory.recallText({ ...input, scope }),
    pinned: () => memory.pinned(scope),
    history: (id) => memory.history(id, scope),
    episode: (id) => memory.episode(id, scope),
    episodes: (query) => memory.episodes({ ...query, scope }),
    recallEpisodes: (input) => memory.recallEpisodes({ ...input, scope }),
    forget: async (target) => {
      // Adding the scope to an empty target would delete the whole scope.
      if (!('id' in target) && !('session' in target)) {
        throw new MemoryError(
          'invalid_input',
          'forget takes { id } or { session }. Use forgetAll for the whole scope.',
        );
      }
      return memory.forget({ ...target, scope });
    },
    forgetAll: () => memory.forget({ scope }),
  };
}

function sessionMemory(
  memory: MemoryClient,
  scope: string,
  session: string,
): SessionMemory {
  assertNonEmpty({ session });
  return {
    capture: async ({ runId, ...input }) => {
      assertNonEmpty({ runId });
      return memory.capture({
        ...input,
        episode: runId,
        // A suffix, so a save that used the run's id does not hide the run.
        operationId: `${runId}:capture`,
        scope,
        session,
      });
    },
    save: (input) => memory.save({ ...input, scope, session }),
    rewrite: (input) => memory.rewrite({ ...input, scope, session }),
    pin: (input) => memory.pin({ ...input, scope, session }),
  };
}
