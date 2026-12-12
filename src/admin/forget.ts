import { MemoryError } from '../error.ts';
import type { ForgetTarget, Store } from '../store/contract.ts';

/**
 * Hard delete, for when something must not be kept: one memory with every
 * version of it, everything from a session, or a whole scope. Nothing is
 * left for `history` to show. Returns how many versions were removed.
 */
export function forget(store: Store, target: ForgetTarget): Promise<number> {
  const keys = Object.keys(target);
  const value = Object.values(target)[0];
  if (keys.length !== 1 || typeof value !== 'string' || value.trim() === '') {
    throw new MemoryError(
      'invalid_input',
      'forget takes exactly one of { id }, { session } or { scope }, not empty.',
    );
  }
  return store.forget(target);
}
