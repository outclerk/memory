import { describe, expect, it, vi } from 'vitest';
import type { Memory } from '../../../src/memory.ts';
import { recall } from '../../../src/reads/recall.ts';
import type { StoredMemory } from '../../../src/store/contract.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { tableEmbedder } from '../embedding/words.ts';

const DIMS = 3;
const JAN = new Date('2026-01-01T00:00:00Z');
const MAR = new Date('2026-03-01T00:00:00Z');

/** The query is [1, 0, 0]; each memory's similarity to it is set by its vector. */
const embedder = tableEmbedder({ 'what to drink': [1, 0, 0] }, DIMS);

const memory = (
  id: string,
  embedding: number[],
  overrides: Partial<StoredMemory> = {},
): StoredMemory => ({
  id,
  scope: 'engineer',
  text: `memory ${id}`,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 's', operationId: `op-${id}` },
  validFrom: JAN,
  embedding,
  ...overrides,
});

async function storeWith(...memories: StoredMemory[]) {
  const store = createInMemoryStore({ dims: DIMS });
  for (const m of memories) await store.write(m.scope, (tx) => tx.insert(m));
  return store;
}

const ids = (hits: { memory: Memory }[]) => hits.map((h) => h.memory.id);

describe('recall', () => {
  it('returns the closest memories in the scope, best first, up to the limit', async () => {
    const store = await storeWith(
      memory('close', [1, 0.1, 0]),
      memory('closer', [1, 0.05, 0]),
      memory('fair', [1, 0.6, 0]),
      memory('elsewhere', [1, 0, 0], { scope: 'team' }),
    );

    const hits = await recall(
      { store, embedder },
      { scope: 'engineer', query: 'what to drink', limit: 2 },
    );

    expect(ids(hits)).toEqual(['closer', 'close']);
    expect(hits[0]?.similarity).toBeCloseTo(0.9988, 3);
  });

  it('leaves out memories below the similarity floor', async () => {
    const store = await storeWith(
      memory('related', [1, 0.5, 0]),
      memory('unrelated', [0.3, 1, 0]),
    );

    const defaults = await recall(
      { store, embedder },
      { scope: 'engineer', query: 'what to drink' },
    );
    const strict = await recall(
      { store, embedder, minSimilarity: 0.95 },
      { scope: 'engineer', query: 'what to drink' },
    );

    expect(ids(defaults)).toEqual(['related']);
    expect(strict).toEqual([]);
  });

  it('ranks a direct save ahead of a slightly closer extracted memory, unless told not to', async () => {
    const extracted = {
      source: { by: 'extraction' as const, session: 's', operationId: 'o' },
    };
    const store = await storeWith(
      memory('extracted', [1, 0.2, 0], extracted),
      memory('direct', [1, 0.3, 0]),
    );
    const query = { scope: 'engineer', query: 'what to drink' };

    expect(ids(await recall({ store, embedder }, query))).toEqual([
      'direct',
      'extracted',
    ]);
    expect(
      ids(await recall({ store, embedder }, { ...query, prefer: 'none' })),
    ).toEqual(['extracted', 'direct']);
    expect(
      ids(
        await recall({ store, embedder }, { ...query, prefer: 'extraction' }),
      ),
    ).toEqual(['extracted', 'direct']);
  });

  it('returns what was true at asOf', async () => {
    const store = await storeWith(
      memory('old', [1, 0, 0], { invalidAt: MAR, invalidatedBy: 'op-r' }),
      memory('new', [1, 0, 0], { validFrom: MAR, supersedes: 'old' }),
    );
    const query = { scope: 'engineer', query: 'what to drink' };

    expect(ids(await recall({ store, embedder }, query))).toEqual(['new']);
    expect(
      ids(
        await recall(
          { store, embedder },
          { ...query, asOf: new Date('2026-02-01') },
        ),
      ),
    ).toEqual(['old']);
  });

  it('returns nothing for a blank query, without calling the model', async () => {
    const store = await storeWith(memory('a', [1, 0, 0]));
    const embed = vi.spyOn(embedder, 'embed');

    expect(
      await recall({ store, embedder }, { scope: 'engineer', query: '  ' }),
    ).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5])('refuses a limit of %d', async (limit) => {
    const store = await storeWith();
    await expect(
      recall(
        { store, embedder },
        { scope: 'engineer', query: 'what to drink', limit },
      ),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
