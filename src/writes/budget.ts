import { MemoryError } from '../error.ts';
import type { Store } from '../store/contract.ts';

/**
 * Characters of pinned text one scope may hold. Pinned memories go into
 * every prompt, so they cost on every turn: the cap keeps them to what
 * nearly every run needs. Characters, since the lib has no tokenizer;
 * about 500 tokens of English.
 */
export const DEFAULT_PINNED_BUDGET_CHARS = 2_000;

/**
 * Refuses a write that would take the scope's pinned text past `budget`.
 * Memories the write replaces no longer count. Run it under the scope's
 * write lock, so two writes cannot both fit in the same room.
 */
export async function assertPinnedBudget(
  store: Store,
  scope: string,
  adding: readonly { readonly text: string }[],
  replaced: ReadonlySet<string>,
  budget = DEFAULT_PINNED_BUDGET_CHARS,
): Promise<void> {
  if (adding.length === 0) return;
  const kept = (await store.pinned(scope)).filter((m) => !replaced.has(m.id));
  const total = [...kept, ...adding].reduce((sum, m) => sum + m.text.length, 0);
  if (total > budget) {
    throw new MemoryError(
      'over_budget',
      `Pinned memories in scope "${scope}" would hold ${total} characters, past the budget of ${budget}. Unpin one first.`,
    );
  }
}
