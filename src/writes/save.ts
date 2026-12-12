import { type CommitResult, commit, type WriteContext } from './commit.ts';

export type SaveInput = {
  readonly scope: string;
  readonly session: string;
  readonly operationId: string;
  readonly text: string;
};

/** A memory the agent chose to keep, word for word. */
export function save(
  context: WriteContext,
  { scope, session, operationId, text }: SaveInput,
): Promise<CommitResult> {
  return commit(context, {
    scope,
    session,
    operationId,
    by: 'direct',
    add: [{ text }],
    invalidate: [],
  });
}
