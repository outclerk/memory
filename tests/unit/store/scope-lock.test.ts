import { describe, expect, it } from 'vitest';
import { createScopeLock } from '../../../src/store/scope-lock.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe('createScopeLock', () => {
  it('runs work on one scope in order', async () => {
    const lock = createScopeLock();
    const order: string[] = [];
    const slow = lock('a', async () => {
      await tick();
      order.push('first');
    });
    const fast = lock('a', async () => {
      order.push('second');
    });
    await Promise.all([slow, fast]);
    expect(order).toEqual(['first', 'second']);
  });

  it('lets other scopes run freely', async () => {
    const lock = createScopeLock();
    const order: string[] = [];
    const slow = lock('a', async () => {
      await tick();
      order.push('a');
    });
    const other = lock('b', async () => {
      order.push('b');
    });
    await Promise.all([slow, other]);
    expect(order).toEqual(['b', 'a']);
  });

  it('releases the scope when work fails', async () => {
    const lock = createScopeLock();
    await expect(
      lock('a', () => Promise.reject(new Error('x'))),
    ).rejects.toThrow('x');
    await expect(lock('a', async () => 'ok')).resolves.toBe('ok');
  });
});
