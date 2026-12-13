import { describe, expect, it, vi } from 'vitest';
import type { Episode } from '../../../src/episode.ts';
import { recallEpisodes } from '../../../src/reads/episodes.ts';
import type { StoredEpisode } from '../../../src/store/contract.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { tableEmbedder } from '../embedding/words.ts';

const DIMS = 3;
const JAN = new Date('2026-01-01T00:00:00Z');

/** The query is [1, 0, 0]; each episode's similarity to it is set by its vector. */
const embedder = tableEmbedder({ reparations: [1, 0, 0] }, DIMS);

const episode = (
  id: string,
  embedding: number[],
  overrides: Partial<Episode> = {},
): StoredEpisode => ({
  id,
  scope: 'director',
  session: 'thread-1',
  at: JAN,
  summary: `Run ${id}.`,
  shown: [],
  embedding,
  ...overrides,
});

async function storeWith(...episodes: StoredEpisode[]) {
  const store = createInMemoryStore({ dims: DIMS });
  for (const e of episodes)
    await store.write(e.scope, (tx) => tx.insertEpisode(e));
  return store;
}

const ids = (hits: { episode: Episode }[]) => hits.map((h) => h.episode.id);

describe('recallEpisodes', () => {
  it('returns the closest runs in the scope, best first, up to the limit', async () => {
    const store = await storeWith(
      episode('close', [1, 0.1, 0]),
      episode('closest', [1, 0, 0]),
      episode('closer', [1, 0.05, 0]),
    );
    const hits = await recallEpisodes(
      { store, embedder },
      { scope: 'director', query: 'reparations', limit: 2 },
    );
    expect(ids(hits)).toEqual(['closest', 'closer']);
  });

  it('leaves out runs below the similarity floor', async () => {
    const store = await storeWith(
      episode('related', [1, 0.2, 0]),
      episode('unrelated', [0.1, 1, 0]),
    );
    const hits = await recallEpisodes(
      { store, embedder, minSimilarity: 0.5 },
      { scope: 'director', query: 'reparations' },
    );
    expect(ids(hits)).toEqual(['related']);
  });

  it('keeps to the sessions given and leaves out the runs excluded', async () => {
    const store = await storeWith(
      episode('a', [1, 0, 0]),
      episode('b', [1, 0, 0], { session: 'thread-2' }),
      episode('c', [1, 0, 0], { session: 'thread-9' }),
    );
    const hits = await recallEpisodes(
      { store, embedder },
      {
        scope: 'director',
        query: 'reparations',
        sessions: ['thread-1', 'thread-2'],
        exclude: ['a'],
      },
    );
    expect(ids(hits)).toEqual(['b']);
  });

  it('returns nothing for a blank query, without calling the model', async () => {
    const embed = vi.fn();
    const hits = await recallEpisodes(
      { store: await storeWith(), embedder: { id: 'x', dims: DIMS, embed } },
      { scope: 'director', query: '   ' },
    );
    expect(hits).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });

  it('refuses a limit that is not a positive whole number', async () => {
    const recalled = recallEpisodes(
      { store: await storeWith(), embedder },
      { scope: 'director', query: 'reparations', limit: 0 },
    );
    await expect(recalled).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
