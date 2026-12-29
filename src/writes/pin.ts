import { type CommitResult, commit, type WriteContext } from './commit.ts';
import { currentVersion } from './rewrite.ts';

export type PinInput = {
  /** The current version of the memory. */
  readonly id: string;
  readonly pinned: boolean;
  readonly session: string;
  readonly operationId: string;
  /** When given, a memory of another scope is not_found. */
  readonly scope?: string;
};

const UNCHANGED: CommitResult = {
  applied: false,
  added: [],
  invalidated: [],
  skipped: [],
};

/**
 * Pins or unpins a memory. Like a rewrite, it adds a new version with the
 * same text, so `history` shows when the pin changed. A pin past the
 * scope's budget is refused.
 */
export async function pin(
  context: WriteContext,
  { id, pinned, session, operationId, scope }: PinInput,
): Promise<CommitResult> {
  const current = await currentVersion(context, id, scope);
  if (current.pinned === pinned) return UNCHANGED;
  return commit(context, {
    scope: current.scope,
    session,
    operationId,
    by: 'direct',
    add: [{ text: current.text, kind: current.kind, pinned, supersedes: id }],
    invalidate: [],
  });
}
