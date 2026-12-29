import { MemoryError } from '../error.ts';
import { isInScope, type Memory } from '../memory.ts';
import {
  assertNonEmpty,
  type CommitResult,
  commit,
  type WriteContext,
} from './commit.ts';

export type RewriteInput = {
  /** The current version of the memory to replace. */
  readonly id: string;
  readonly text: string;
  readonly session: string;
  readonly operationId: string;
  /** When given, a memory of another scope is not_found. */
  readonly scope?: string;
};

/**
 * Replaces a memory's text. The old version is invalidated, not edited, so
 * `history` still shows what it said and when. Kind and pin carry over.
 */
export async function rewrite(
  context: WriteContext,
  { id, text, session, operationId, scope }: RewriteInput,
): Promise<CommitResult> {
  const current = await currentVersion(context, id, scope);
  return commit(context, {
    scope: current.scope,
    session,
    operationId,
    by: 'direct',
    add: [{ text, kind: current.kind, supersedes: id }],
    invalidate: [],
  });
}

/** The memory `id`, or not_found. The same error when `scope` is not its own. */
export async function currentVersion(
  { store }: WriteContext,
  id: string,
  scope?: string,
): Promise<Memory> {
  assertNonEmpty({ id });
  const current = await store.get(id);
  if (!current || !isInScope(current, scope)) {
    throw new MemoryError('not_found', `No memory ${id}.`);
  }
  return current;
}
