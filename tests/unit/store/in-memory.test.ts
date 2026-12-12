import { describe, expect, it } from 'vitest';
import type { StoredMemory } from '../../../src/store/contract.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';

const JAN = new Date('2026-01-01');
const FEB = new Date('2026-02-01');
const MAR = new Date('2026-03-01');

const stored = (
  id: string,
  embedding: number[],
  overrides: Partial<StoredMemory> = {},
): StoredMemory => ({
  id,
  scope: 'team',
  text: `memory ${id}`,
  source: { by: 'direct', session: 'sess-1', operationId: `op-${id}` },
  validFrom: JAN,
  embedding,
  ...overrides,
});

const seeded = async (...memories: StoredMemory[]) => {
  const store = createInMemoryStore();
  for (const memory of memories) {
    await store.write(memory.scope, (tx) => tx.insert(memory));
  }
  return store;
};

const ids = (list: { id: string }[]) => list.map((m) => m.id);

describe('createInMemoryStore', () => {
  it('searches one scope by similarity, best first, up to the limit', async () => {
    const store = await seeded(
      stored('far', [0, 1]),
      stored('near', [1, 0.1]),
      stored('mid', [1, 1]),
      stored('other', [1, 0], { scope: 'elsewhere' }),
    );
    const hits = await store.search({
      scope: 'team',
      embedding: [1, 0],
      limit: 2,
    });
    expect(hits.map((h) => h.memory.id)).toEqual(['near', 'mid']);
    expect(hits[0]?.similarity).toBeGreaterThan(hits[1]?.similarity ?? 1);
    expect(hits[0]?.memory).not.toHaveProperty('embedding');
  });

  it('leaves invalidated memories out, unless asOf is before the invalidation', async () => {
    const store = await seeded(stored('old', [1, 0]));
    await store.write('team', (tx) =>
      tx.invalidate({ id: 'old', at: MAR, by: 'op-x' }),
    );
    const now = await store.search({
      scope: 'team',
      embedding: [1, 0],
      limit: 5,
    });
    const then = await store.search({
      scope: 'team',
      embedding: [1, 0],
      limit: 5,
      asOf: FEB,
    });
    expect(now).toEqual([]);
    expect(then.map((h) => h.memory)).toMatchObject([
      { id: 'old', invalidAt: MAR, invalidatedBy: 'op-x' },
    ]);
    expect(await store.valid('team')).toEqual([]);
    expect(ids(await store.valid('team', FEB))).toEqual(['old']);
  });

  it('leaves out memories that were not yet valid at asOf', async () => {
    const store = await seeded(stored('later', [1, 0], { validFrom: MAR }));
    expect(await store.valid('team', FEB)).toEqual([]);
  });

  it('keeps nothing from a write whose work throws', async () => {
    const store = createInMemoryStore();
    const failed = store.write('team', async (tx) => {
      await tx.insert(stored('a', [1, 0]));
      await tx.markSeen('op-1');
      throw new Error('boom');
    });
    await expect(failed).rejects.toThrow('boom');
    expect(await store.valid('team')).toEqual([]);
    expect(await store.write('team', (tx) => tx.seen('op-1'))).toBe(false);
  });

  it('serializes writes on one scope so a repeated operation is seen', async () => {
    const store = createInMemoryStore();
    const once = () =>
      store.write('team', async (tx) => {
        if (await tx.seen('op-1')) return 'skipped';
        await new Promise((resolve) => setTimeout(resolve, 1));
        await tx.markSeen('op-1');
        return 'applied';
      });
    expect(await Promise.all([once(), once()])).toEqual(['applied', 'skipped']);
  });

  it.each([
    [
      'a duplicate id',
      async (store: Awaited<ReturnType<typeof seeded>>) =>
        store.write('team', (tx) => tx.insert(stored('a', [1, 0]))),
      'conflict',
    ],
    [
      'a memory from another scope',
      async (store: Awaited<ReturnType<typeof seeded>>) =>
        store.write('team', (tx) =>
          tx.insert(stored('b', [1, 0], { scope: 'x' })),
        ),
      'invalid_input',
    ],
    [
      'invalidating an unknown id',
      async (store: Awaited<ReturnType<typeof seeded>>) =>
        store.write('team', (tx) =>
          tx.invalidate({ id: 'nope', at: FEB, by: 'op' }),
        ),
      'not_found',
    ],
    [
      'invalidating across scopes',
      async (store: Awaited<ReturnType<typeof seeded>>) =>
        store.write('x', (tx) => tx.invalidate({ id: 'a', at: FEB, by: 'op' })),
      'not_found',
    ],
  ])('refuses %s', async (_, act, code) => {
    const store = await seeded(stored('a', [1, 0]));
    await expect(act(store)).rejects.toMatchObject({
      name: 'MemoryError',
      code,
    });
  });

  it('refuses to invalidate a memory twice', async () => {
    const store = await seeded(stored('a', [1, 0]));
    const invalidate = () =>
      store.write('team', (tx) =>
        tx.invalidate({ id: 'a', at: FEB, by: 'op' }),
      );
    await invalidate();
    await expect(invalidate()).rejects.toMatchObject({ code: 'conflict' });
  });

  it('gives every version of a memory, oldest first, from any version', async () => {
    const store = await seeded(
      stored('v1', [1, 0]),
      stored('v2', [1, 0], { supersedes: 'v1', validFrom: FEB }),
      stored('v3', [1, 0], { supersedes: 'v2', validFrom: MAR }),
      stored('unrelated', [1, 0]),
    );
    expect(ids(await store.versions('v1'))).toEqual(['v1', 'v2', 'v3']);
    expect(ids(await store.versions('v3'))).toEqual(['v1', 'v2', 'v3']);
    expect(await store.versions('ghost')).toEqual([]);
    expect((await store.get('v2'))?.supersedes).toBe('v1');
  });

  it.each([
    ['an id, with all its versions', { id: 'v2' }, ['s2', 'x']],
    ['a session', { session: 'sess-2' }, ['v1', 'v2', 'x']],
    ['a scope', { scope: 'team' }, ['x']],
  ])('forgets by %s', async (_, target, left) => {
    const store = await seeded(
      stored('v1', [1, 0]),
      stored('v2', [1, 0], { supersedes: 'v1' }),
      stored('s2', [1, 0], {
        source: { by: 'extraction', session: 'sess-2', operationId: 'o' },
      }),
      stored('x', [1, 0], { scope: 'elsewhere' }),
    );
    const removed = await store.forget(target);
    const remaining = [
      ...(await store.valid('team')),
      ...(await store.valid('elsewhere')),
    ];
    expect(ids(remaining).sort()).toEqual(left);
    expect(removed).toBe(4 - left.length);
    expect(await store.get('v1').then((m) => m?.id)).toBe(
      left.includes('v1') ? 'v1' : undefined,
    );
  });

  it('refuses every call once closed', async () => {
    const store = createInMemoryStore();
    await store.close();
    await expect(store.valid('team')).rejects.toMatchObject({ code: 'closed' });
  });
});
