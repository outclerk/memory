import { afterEach, describe, expect, it } from 'vitest';
import type { Episode } from '../../../src/episode.ts';
import type { Store, StoredEpisode } from '../../../src/store/contract.ts';
import type { StoreContractOptions } from './contract.suite.ts';

/**
 * The episode rules every Store must keep, beside `describeStoreContract`.
 * Each store's test file runs both.
 */

const JAN = new Date('2026-01-01T00:00:00Z');
const FEB = new Date('2026-02-01T00:00:00Z');
const MAR = new Date('2026-03-01T00:00:00Z');

const episode = (id: string, overrides: Partial<Episode> = {}): Episode => ({
  id,
  scope: 'team',
  session: 'thread-1',
  at: JAN,
  summary: `Run ${id}.`,
  shown: ['m1'],
  ...overrides,
});

export function describeEpisodeContract(
  name: string,
  { dims, open }: StoreContractOptions,
): void {
  /** A vector of the store's size: the given values, then zeros. */
  const vec = (...values: number[]): number[] =>
    Array.from({ length: dims }, (_, i) => values[i] ?? 0);
  const stored = (e: Episode, embedding = vec(1)): StoredEpisode => ({
    ...e,
    embedding,
  });
  const opened: Store[] = [];
  const seededWith = async (...episodes: StoredEpisode[]) => {
    const store = await open();
    opened.push(store);
    for (const e of episodes) {
      await store.write(e.scope, (tx) => tx.insertEpisode(e));
    }
    return store;
  };
  const seeded = (...episodes: Episode[]) =>
    seededWith(...episodes.map((e) => stored(e)));

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((store) => store.close()));
  });

  describe(`${name}: episodes`, () => {
    it('reads back every field, with or without an outcome', async () => {
      const failed = episode('run-2', {
        outcome: { result: 'fail', signal: 'cancelled' },
      });
      const store = await seeded(episode('run-1'), failed);
      expect(await store.episode('run-1')).toEqual(episode('run-1'));
      expect(await store.episode('run-2')).toEqual(failed);
      expect(await store.episode('ghost')).toBeUndefined();
    });

    it('refuses an episode id already taken, with conflict', async () => {
      const store = await seeded(episode('run-1'));
      const again = store.write('elsewhere', (tx) =>
        tx.insertEpisode(stored(episode('run-1', { scope: 'elsewhere' }))),
      );
      await expect(again).rejects.toMatchObject({ code: 'conflict' });
    });

    it('lists one scope oldest first, by session, date and result', async () => {
      const store = await seeded(
        episode('a', { at: JAN }),
        episode('b', { at: MAR, session: 'thread-2' }),
        episode('c', {
          at: FEB,
          outcome: { result: 'fail', signal: 'cancelled' },
        }),
        episode('x', { scope: 'elsewhere' }),
      );
      const ids = async (q: Parameters<Store['episodes']>[0]) =>
        (await store.episodes(q)).map((e) => e.id);

      expect(await ids({ scope: 'team' })).toEqual(['a', 'c', 'b']);
      expect(await ids({ scope: 'team', session: 'thread-1' })).toEqual([
        'a',
        'c',
      ]);
      expect(await ids({ scope: 'team', since: FEB })).toEqual(['c', 'b']);
      expect(await ids({ scope: 'team', result: 'fail' })).toEqual(['c']);
      expect(await ids({ scope: 'team', last: 2 })).toEqual(['c', 'b']);
      expect(
        await ids({ scope: 'team', session: 'thread-1', last: 1 }),
      ).toEqual(['c']);
    });

    it('forgets the episodes of a session or a scope', async () => {
      const store = await seeded(
        episode('a'),
        episode('b', { session: 'thread-2' }),
      );
      await store.forget({ session: 'thread-1' });
      expect(await store.episode('a')).toBeUndefined();
      expect(await store.episode('b')).toBeDefined();
      await store.forget({ scope: 'team' });
      expect(await store.episodes({ scope: 'team' })).toEqual([]);
    });

    it('forgets a session in one scope, leaving its name in others', async () => {
      const store = await seeded(
        episode('a'),
        episode('x', { scope: 'elsewhere' }),
      );
      await store.forget({ session: 'thread-1', scope: 'team' });
      expect(await store.episode('a')).toBeUndefined();
      expect(await store.episode('x')).toBeDefined();
    });

    it('keeps no episode from a write whose work throws', async () => {
      const store = await seeded();
      const failed = store.write('team', async (tx) => {
        await tx.insertEpisode(stored(episode('run-1')));
        throw new Error('boom');
      });
      await expect(failed).rejects.toThrow('boom');
      expect(await store.episode('run-1')).toBeUndefined();
    });
  });

  describe(`${name}: episode search`, () => {
    const ranked = async (
      store: Store,
      q: Partial<Parameters<Store['searchEpisodes']>[0]> = {},
    ) =>
      (
        await store.searchEpisodes({
          scope: 'team',
          embedding: vec(1, 0),
          limit: 10,
          ...q,
        })
      ).map((hit) => hit.episode.id);

    it('ranks a scope by meaning, closest first, without the vector', async () => {
      const store = await seededWith(
        stored(episode('far'), vec(0, 1)),
        stored(episode('near'), vec(1, 0)),
        stored(episode('mid'), vec(1, 1)),
        stored(episode('x', { scope: 'elsewhere' }), vec(1, 0)),
      );
      const hits = await store.searchEpisodes({
        scope: 'team',
        embedding: vec(1, 0),
        limit: 2,
      });
      expect(hits.map((h) => h.episode.id)).toEqual(['near', 'mid']);
      expect(hits[0]?.similarity).toBeCloseTo(1);
      expect(hits[0]?.episode).toEqual(episode('near'));
    });

    it('keeps to the sessions given, and leaves out the runs excluded', async () => {
      const store = await seededWith(
        stored(episode('a'), vec(1, 0)),
        stored(episode('b', { session: 'thread-2' }), vec(1, 0)),
        stored(episode('c', { session: 'thread-3' }), vec(1, 0)),
      );
      expect(
        (await ranked(store, { sessions: ['thread-1', 'thread-2'] })).sort(),
      ).toEqual(['a', 'b']);
      expect((await ranked(store, { exclude: ['a', 'c'] })).sort()).toEqual([
        'b',
      ]);
      expect(await ranked(store, { sessions: [] })).toEqual([]);
    });

    it('forgets an episode from search too', async () => {
      const store = await seeded(episode('a'));
      await store.forget({ session: 'thread-1' });
      expect(await ranked(store)).toEqual([]);
    });
  });
}
