import { afterEach, describe, expect, it } from 'vitest';
import type { Store, StoredMemory } from '../../../src/store/contract.ts';

/**
 * The rules every Store must keep. Each store's test file runs this suite,
 * so the in-memory store and the Postgres store cannot drift apart.
 */
export type StoreContractOptions = {
  /** Vector size the store under test accepts. */
  dims: number;
  /** A store with nothing in it. */
  open: () => Promise<Store>;
};

const JAN = new Date('2026-01-01T00:00:00Z');
const FEB = new Date('2026-02-01T00:00:00Z');
const MAR = new Date('2026-03-01T00:00:00Z');

const ids = (list: { id: string }[]) => list.map((m) => m.id);

export function describeStoreContract(
  name: string,
  { dims, open }: StoreContractOptions,
): void {
  /** A vector of the store's size: the given values, then zeros. */
  const vec = (...values: number[]): number[] =>
    Array.from({ length: dims }, (_, i) => values[i] ?? 0);

  const stored = (
    id: string,
    embedding = vec(1, 0),
    overrides: Partial<StoredMemory> = {},
  ): StoredMemory => ({
    id,
    scope: 'team',
    text: `memory ${id}`,
    kind: 'fact',
    pinned: false,
    source: { by: 'direct', session: 'sess-1', operationId: `op-${id}` },
    validFrom: JAN,
    embedding,
    ...overrides,
  });

  const opened: Store[] = [];
  const fresh = async () => {
    const store = await open();
    opened.push(store);
    return store;
  };
  const seeded = async (...memories: StoredMemory[]) => {
    const store = await fresh();
    for (const memory of memories) {
      await store.write(memory.scope, (tx) => tx.insert(memory));
    }
    return store;
  };

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((store) => store.close()));
  });

  describe(name, () => {
    it('searches one scope by similarity, best first, up to the limit', async () => {
      const store = await seeded(
        stored('far', vec(0, 1)),
        stored('near', vec(1, 0.1)),
        stored('mid', vec(1, 1)),
        stored('other', vec(1, 0), { scope: 'elsewhere' }),
      );
      const hits = await store.search({
        scope: 'team',
        embedding: vec(1, 0),
        limit: 2,
      });
      expect(hits.map((h) => h.memory.id)).toEqual(['near', 'mid']);
      expect(hits[0]?.similarity).toBeGreaterThan(hits[1]?.similarity ?? 1);
      expect(hits[0]?.memory).not.toHaveProperty('embedding');
    });

    it('leaves invalidated memories out, unless asOf is before the invalidation', async () => {
      const store = await seeded(stored('old'));
      await store.write('team', (tx) =>
        tx.invalidate({ id: 'old', at: MAR, by: 'op-x' }),
      );
      const query = { scope: 'team', embedding: vec(1, 0), limit: 5 };
      expect(await store.search(query)).toEqual([]);
      const then = await store.search({ ...query, asOf: FEB });
      expect(then.map((h) => h.memory)).toMatchObject([
        { id: 'old', invalidAt: MAR, invalidatedBy: 'op-x' },
      ]);
      expect(await store.valid('team')).toEqual([]);
      expect(ids(await store.valid('team', FEB))).toEqual(['old']);
    });

    it('leaves out memories that were not yet valid at asOf', async () => {
      const store = await seeded(
        stored('later', vec(1, 0), { validFrom: MAR }),
      );
      expect(await store.valid('team', FEB)).toEqual([]);
    });

    it('reads back every field it was given', async () => {
      const memory = stored('full', vec(1, 0), {
        source: {
          by: 'extraction',
          session: 's',
          operationId: 'o',
          turns: [2, 4],
        },
        supersedes: 'older',
        kind: 'lesson',
        pinned: true,
      });
      const store = await seeded(memory);
      const { embedding: _, ...expected } = memory;
      expect(await store.get('full')).toEqual(expected);
      expect(await store.get('ghost')).toBeUndefined();
    });

    it('lists the valid pinned memories of one scope, oldest first', async () => {
      const store = await seeded(
        stored('pin-a', vec(1, 0), { pinned: true }),
        stored('plain', vec(1, 0)),
        stored('pin-b', vec(0, 1), { pinned: true, validFrom: FEB }),
        stored('pin-other', vec(1, 0), { pinned: true, scope: 'elsewhere' }),
        stored('pin-old', vec(1, 0), { pinned: true }),
      );
      await store.write('team', (tx) =>
        tx.invalidate({ id: 'pin-old', at: MAR, by: 'op-x' }),
      );
      expect(ids(await store.pinned('team'))).toEqual(['pin-a', 'pin-b']);
    });

    it('keeps nothing from a write whose work throws', async () => {
      const store = await fresh();
      const failed = store.write('team', async (tx) => {
        await tx.insert(stored('a'));
        await tx.markSeen('op-1');
        throw new Error('boom');
      });
      await expect(failed).rejects.toThrow('boom');
      expect(await store.valid('team')).toEqual([]);
      expect(await store.write('team', (tx) => tx.seen('op-1'))).toBe(false);
    });

    it('serializes writes on one scope so a repeated operation is seen', async () => {
      const store = await fresh();
      const once = () =>
        store.write('team', async (tx) => {
          if (await tx.seen('op-1')) return 'skipped';
          await new Promise((resolve) => setTimeout(resolve, 20));
          await tx.markSeen('op-1');
          return 'applied';
        });
      const results = await Promise.all([once(), once()]);
      expect([...results].sort()).toEqual(['applied', 'skipped']);
    });

    it.each([
      [
        'a duplicate id',
        'team',
        (s: typeof stored) => ({ insert: s('a') }),
        'conflict',
      ],
      [
        'a memory from another scope',
        'team',
        (s: typeof stored) => ({ insert: s('b', undefined, { scope: 'x' }) }),
        'invalid_input',
      ],
      [
        'a vector of the wrong size',
        'team',
        (s: typeof stored) => ({ insert: s('c', [1, 0, 0]) }),
        'dimension_mismatch',
      ],
      [
        'invalidating an unknown id',
        'team',
        () => ({ invalidate: 'nope' }),
        'not_found',
      ],
      [
        'invalidating across scopes',
        'x',
        () => ({ invalidate: 'a' }),
        'not_found',
      ],
    ] as const)('refuses %s', async (_, scope, build, code) => {
      const store = await seeded(stored('a'));
      const action: { insert?: StoredMemory; invalidate?: string } =
        build(stored);
      const act = store.write(scope, async (tx) => {
        if (action.insert) await tx.insert(action.insert);
        if (action.invalidate) {
          await tx.invalidate({ id: action.invalidate, at: FEB, by: 'op' });
        }
      });
      await expect(act).rejects.toMatchObject({ name: 'MemoryError', code });
    });

    it('refuses to search with a vector of the wrong size', async () => {
      const store = await fresh();
      const search = store.search({
        scope: 'team',
        embedding: [1, 0, 0],
        limit: 1,
      });
      await expect(search).rejects.toMatchObject({
        code: 'dimension_mismatch',
      });
    });

    it('refuses to invalidate a memory twice', async () => {
      const store = await seeded(stored('a'));
      const invalidate = () =>
        store.write('team', (tx) =>
          tx.invalidate({ id: 'a', at: FEB, by: 'op' }),
        );
      await invalidate();
      await expect(invalidate()).rejects.toMatchObject({ code: 'conflict' });
    });

    it('gives every version of a memory, oldest first, from any version', async () => {
      const store = await seeded(
        stored('v1'),
        stored('v2', vec(1, 0), { supersedes: 'v1', validFrom: FEB }),
        stored('v3', vec(1, 0), { supersedes: 'v2', validFrom: MAR }),
        stored('unrelated'),
      );
      expect(ids(await store.versions('v1'))).toEqual(['v1', 'v2', 'v3']);
      expect(ids(await store.versions('v3'))).toEqual(['v1', 'v2', 'v3']);
      expect(await store.versions('ghost')).toEqual([]);
    });

    it.each([
      ['an id, with all its versions', { id: 'v2' }, ['s2', 'x']],
      ['a session', { session: 'sess-2' }, ['v1', 'v2', 'x']],
      ['a scope', { scope: 'team' }, ['x']],
      ['an id in its scope', { id: 'v2', scope: 'team' }, ['s2', 'x']],
      [
        'an id in another scope, taking nothing',
        { id: 'v2', scope: 'elsewhere' },
        ['s2', 'v1', 'v2', 'x'],
      ],
      [
        'a session in one scope',
        { session: 'sess-1', scope: 'team' },
        ['s2', 'x'],
      ],
    ])('forgets by %s', async (_, target, left) => {
      const store = await seeded(
        stored('v1'),
        stored('v2', vec(1, 0), { supersedes: 'v1' }),
        stored('s2', vec(1, 0), {
          source: { by: 'extraction', session: 'sess-2', operationId: 'o' },
        }),
        stored('x', vec(1, 0), { scope: 'elsewhere' }),
      );
      const removed = await store.forget(target);
      const remaining = [
        ...(await store.valid('team')),
        ...(await store.valid('elsewhere')),
      ];
      expect(ids(remaining).sort()).toEqual(left);
      expect(removed).toBe(4 - left.length);
    });

    it('refuses every call once closed, and closes twice safely', async () => {
      const store = await fresh();
      await store.close();
      await store.close();
      await expect(store.valid('team')).rejects.toMatchObject({
        code: 'closed',
      });
    });
  });
}
