import type { Memory } from '../memory.ts';
import type { Store } from '../store/contract.ts';

/**
 * Every version of the memory `id` belongs to, oldest first: what it said,
 * when it held, and which write replaced it. Empty when `id` is unknown or
 * forgotten.
 */
export function history(store: Store, id: string): Promise<Memory[]> {
  return store.versions(id);
}
