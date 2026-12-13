import { describe, expect, it } from 'vitest';
import { reembed } from '../../../src/admin/reembed.ts';
import type { Embedder } from '../../../src/embedding/embedder.ts';
import type { Store, StoredMemory } from '../../../src/store/contract.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';

const OLD_DIMS = 2;
const NEW_DIMS = 3;

/** The new model: every text maps to [1, 0, 0], so every memory matches. */
const newEmbedder: Embedder = {
  id: 'new-model',
  dims: NEW_DIMS,
  embed: async (texts) => texts.map(() => [1, 0, 0]),
};

const stored = (id: string): StoredMemory => ({
  id,
  scope: 'engineer',
  text: `memory ${id}`,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 's', operationId: `op-${id}` },
  validFrom: new Date('2026-01-01'),
  embedding: [1, 0],
});

async function storeWith(count: number): Promise<Store> {
  const store = createInMemoryStore({ dims: OLD_DIMS });
  for (let i = 1; i <= count; i++) {
    await store.write('engineer', (tx) => tx.insert(stored(`m${i}`)));
  }
  return store;
}

const search = (store: Store, embedding: number[]) =>
  store.search({ scope: 'engineer', embedding, limit: 10 });

describe('reembed', () => {
  it('moves every memory to the new embedder, then searches with it', async () => {
    const store = await storeWith(3);

    await reembed(store, { embedder: newEmbedder, batchSize: 2 });

    expect(await search(store, [1, 0, 0])).toHaveLength(3);
    await expect(search(store, [1, 0])).rejects.toMatchObject({
      code: 'dimension_mismatch',
    });
  });

  it('moves episodes with the memories, so runs stay findable by meaning', async () => {
    const store = await storeWith(1);
    await store.write('engineer', (tx) =>
      tx.insertEpisode({
        id: 'run-1',
        scope: 'engineer',
        session: 's',
        at: new Date('2026-01-01'),
        summary: 'Fixed the build.',
        shown: [],
        embedding: [1, 0],
      }),
    );

    await reembed(store, { embedder: newEmbedder, batchSize: 1 });

    const hits = await store.searchEpisodes({
      scope: 'engineer',
      embedding: [1, 0, 0],
      limit: 5,
    });
    expect(hits.map((h) => h.episode.id)).toEqual(['run-1']);
  });

  it('keeps search on the old vectors until the switch', async () => {
    const store = await storeWith(3);
    const seenDuring: number[] = [];

    await reembed(store, {
      embedder: newEmbedder,
      batchSize: 1,
      onProgress: () => {
        void search(store, [1, 0]).then((hits) => seenDuring.push(hits.length));
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seenDuring).toEqual([3, 3, 3]);
  });

  it('re-embeds memories written during the move before switching', async () => {
    const store = await storeWith(2);
    let written = false;

    await reembed(store, {
      embedder: newEmbedder,
      batchSize: 1,
      onProgress: async () => {
        if (written) return;
        written = true;
        await store.write('engineer', (tx) => tx.insert(stored('late')));
      },
    });

    const hits = await search(store, [1, 0, 0]);
    expect(hits.map((h) => h.memory.id).sort()).toEqual(['late', 'm1', 'm2']);
  });

  it('resumes after being stopped, and refuses a different target meanwhile', async () => {
    const store = await storeWith(3);
    const stop = new AbortController();

    const stopped = reembed(store, {
      embedder: newEmbedder,
      batchSize: 1,
      signal: stop.signal,
      onProgress: ({ done }) => {
        if (done === 1) stop.abort();
      },
    });
    await expect(stopped).rejects.toThrow();
    expect(await store.reembed.pending(10)).toHaveLength(2);

    const other: Embedder = { ...newEmbedder, id: 'other-model' };
    await expect(reembed(store, { embedder: other })).rejects.toMatchObject({
      code: 'conflict',
    });

    await reembed(store, { embedder: newEmbedder });
    expect(await search(store, [1, 0, 0])).toHaveLength(3);
  });

  it('fails with embedder_failed when the model returns too few vectors', async () => {
    const store = await storeWith(2);
    const short: Embedder = { ...newEmbedder, embed: async () => [[1, 0, 0]] };

    await expect(
      reembed(store, { embedder: short, batchSize: 2 }),
    ).rejects.toMatchObject({ code: 'embedder_failed' });
    expect(await search(store, [1, 0])).toHaveLength(2);
  });
});
