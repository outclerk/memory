/**
 * A lock per scope, inside one process: a write to a scope waits for the
 * writes before it on that scope, while other scopes run freely. Failed work
 * releases the scope like finished work does.
 */
export type ScopeLock = <T>(
  scope: string,
  work: () => Promise<T>,
) => Promise<T>;

export function createScopeLock(): ScopeLock {
  const tails = new Map<string, Promise<unknown>>();
  return (scope, work) => {
    const before = tails.get(scope) ?? Promise.resolve();
    const result = before.then(work, work);
    const tail = result.catch(() => undefined);
    tails.set(scope, tail);
    void tail.then(() => {
      if (tails.get(scope) === tail) tails.delete(scope);
    });
    return result;
  };
}
