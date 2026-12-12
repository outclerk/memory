import { describe, expect, it } from 'vitest';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { rewrite } from '../../../src/writes/rewrite.ts';
import { save } from '../../../src/writes/save.ts';
import { testClock, wordEmbedder } from '../embedding/words.ts';

const MARCH = '2026-03-01T00:00:00Z';
const APRIL = '2026-04-01T00:00:00Z';

/** A store holding one saved memory, `m1`, from March. */
async function withSavedMemory(text = 'Prefers replies in Portuguese.') {
  const store = createInMemoryStore({ dims: 64 });
  const clock = testClock(MARCH);
  let n = 0;
  const context = {
    store,
    embedder: wordEmbedder(),
    now: clock.now,
    newId: () => `m${++n}`,
  };
  await save(context, {
    scope: 'engineer',
    session: 'run-1',
    operationId: 'op-save',
    text,
    kind: 'lesson',
    pinned: true,
  });
  clock.set(APRIL);
  return { store, context };
}

const change = (id: string, text: string, operationId = 'op-rewrite') => ({
  id,
  text,
  session: 'run-2',
  operationId,
});

describe('rewrite', () => {
  it('adds a new version and invalidates the old one, keeping both', async () => {
    const { store, context } = await withSavedMemory();

    const result = await rewrite(
      context,
      change('m1', 'Prefers replies in English.'),
    );

    expect(result.invalidated).toEqual(['m1']);
    expect(result.added).toMatchObject([
      {
        id: 'm2',
        scope: 'engineer',
        text: 'Prefers replies in English.',
        supersedes: 'm1',
        validFrom: new Date(APRIL),
        source: { by: 'direct', session: 'run-2', operationId: 'op-rewrite' },
      },
    ]);
    const versions = await store.versions('m2');
    expect(versions.map((m) => m.text)).toEqual([
      'Prefers replies in Portuguese.',
      'Prefers replies in English.',
    ]);
    expect(versions[0]).toMatchObject({
      invalidAt: new Date(APRIL),
      invalidatedBy: 'op-rewrite',
    });
    expect((await store.valid('engineer')).map((m) => m.id)).toEqual(['m2']);
  });

  it('keeps the kind and the pin of the version it replaces', async () => {
    const { context } = await withSavedMemory();

    const result = await rewrite(
      context,
      change('m1', 'Prefers replies in English.'),
    );

    expect(result.added[0]).toMatchObject({ kind: 'lesson', pinned: true });
  });

  it('allows the new wording to be nearly the same as the old', async () => {
    const { context } = await withSavedMemory('Likes tea.');

    const result = await rewrite(context, change('m1', 'Likes tea!'));

    expect(result.added.map((m) => m.text)).toEqual(['Likes tea!']);
    expect(result.skipped).toEqual([]);
  });

  it('changes nothing when the same operation is retried', async () => {
    const { store, context } = await withSavedMemory();

    await rewrite(context, change('m1', 'Prefers replies in English.'));
    const retry = await rewrite(context, change('m2', 'Prefers French.'));

    expect(retry.applied).toBe(false);
    expect((await store.versions('m1')).length).toBe(2);
  });

  it('refuses an unknown id with not_found', async () => {
    const { context } = await withSavedMemory();

    await expect(
      rewrite(context, change('ghost', 'Anything.')),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('refuses a version that was already replaced, with conflict', async () => {
    const { store, context } = await withSavedMemory();
    await rewrite(context, change('m1', 'Prefers replies in English.', 'op-a'));

    const stale = rewrite(context, change('m1', 'Prefers French.', 'op-b'));

    await expect(stale).rejects.toMatchObject({ code: 'conflict' });
    expect((await store.valid('engineer')).map((m) => m.text)).toEqual([
      'Prefers replies in English.',
    ]);
  });
});
