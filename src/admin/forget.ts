import { MemoryError } from '../error.ts';
import type { ForgetTarget, Store } from '../store/contract.ts';

/** The keys a target may have, in any order. */
const TARGETS = ['id', 'session', 'scope', 'id,scope', 'scope,session'];

/**
 * Hard delete, for when something must not be kept: one memory with every
 * version of it, everything from a session, or a whole scope. Nothing is
 * left for `history` to show. Returns how many versions were removed.
 *
 * Every key must hold a value: a scope passed as undefined would otherwise
 * delete in every scope.
 */
export function forget(store: Store, target: ForgetTarget): Promise<number> {
  const keys = Object.keys(target).sort().join(',');
  const filled = Object.values(target).every(
    (value) => typeof value === 'string' && value.trim() !== '',
  );
  if (!TARGETS.includes(keys) || !filled) {
    throw new MemoryError(
      'invalid_input',
      'forget takes { id }, { session } or { scope }, not empty. The first two may add a scope.',
    );
  }
  return store.forget(target);
}
