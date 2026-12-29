import { isInScope, type Memory } from '../memory.ts';
import type { Store } from '../store/contract.ts';

/**
 * Every version of the memory `id` belongs to, oldest first: what it said,
 * when it held, and which write replaced it. Empty when `id` is unknown or
 * forgotten, or belongs to a scope other than the one given.
 */
export async function history(
  store: Store,
  id: string,
  scope?: string,
): Promise<Memory[]> {
  const versions = await store.versions(id);
  return versions.filter((m) => isInScope(m, scope));
}
