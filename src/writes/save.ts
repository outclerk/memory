import type { MemoryKind } from '../memory.ts';
import { type CommitResult, commit, type WriteContext } from './commit.ts';

export type SaveInput = {
  readonly scope: string;
  readonly session: string;
  readonly operationId: string;
  readonly text: string;
  readonly kind: MemoryKind;
  /** Default false. Refused past the scope's pinned budget. */
  readonly pinned?: boolean;
};

/** A memory the agent chose to keep, word for word. */
export function save(
  context: WriteContext,
  { scope, session, operationId, text, kind, pinned = false }: SaveInput,
): Promise<CommitResult> {
  return commit(context, {
    scope,
    session,
    operationId,
    by: 'direct',
    add: [{ text, kind, pinned }],
    invalidate: [],
  });
}
