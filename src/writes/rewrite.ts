import { MemoryError } from '../error.ts';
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
};

/**
 * Replaces a memory's text. The old version is invalidated, not edited, so
 * `history` still shows what it said and when.
 */
export async function rewrite(
  context: WriteContext,
  { id, text, session, operationId }: RewriteInput,
): Promise<CommitResult> {
  assertNonEmpty({ id });
  const current = await context.store.get(id);
  if (!current) throw new MemoryError('not_found', `No memory ${id}.`);
  return commit(context, {
    scope: current.scope,
    session,
    operationId,
    by: 'direct',
    add: [{ text, supersedes: id }],
    invalidate: [],
  });
}
