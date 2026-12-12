import { describe, expect, it } from 'vitest';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { pin } from '../../../src/writes/pin.ts';
import { save } from '../../../src/writes/save.ts';
import { testClock, wordEmbedder } from '../embedding/words.ts';

const MARCH = '2026-03-01T00:00:00Z';
const APRIL = '2026-04-01T00:00:00Z';

/** A store holding one saved, unpinned fact, `m1`, from March. */
async function withSavedMemory(budget?: number) {
  const store = createInMemoryStore({ dims: 64 });
  const clock = testClock(MARCH);
  let n = 0;
  const context = {
    store,
    embedder: wordEmbedder(),
    now: clock.now,
    newId: () => `m${++n}`,
    ...(budget === undefined ? {} : { pinnedBudgetChars: budget }),
  };
  await save(context, {
    scope: 'engineer',
    session: 'run-1',
    operationId: 'op-save',
    text: 'The deploy lives on Coolify.',
    kind: 'fact',
  });
  clock.set(APRIL);
  return { store, context };
}

const toggle = (id: string, pinned: boolean, operationId = 'op-pin') => ({
  id,
  pinned,
  session: 'console',
  operationId,
});

describe('pin', () => {
  it('pins by adding a new version, so history shows when it changed', async () => {
    const { store, context } = await withSavedMemory();

    const result = await pin(context, toggle('m1', true));

    expect(result.invalidated).toEqual(['m1']);
    expect(result.added).toMatchObject([
      {
        id: 'm2',
        text: 'The deploy lives on Coolify.',
        kind: 'fact',
        pinned: true,
        supersedes: 'm1',
        validFrom: new Date(APRIL),
      },
    ]);
    expect((await store.pinned('engineer')).map((m) => m.id)).toEqual(['m2']);
  });

  it('unpins the same way', async () => {
    const { store, context } = await withSavedMemory();
    await pin(context, toggle('m1', true, 'op-a'));

    const result = await pin(context, toggle('m2', false, 'op-b'));

    expect(result.added[0]).toMatchObject({ pinned: false, supersedes: 'm2' });
    expect(await store.pinned('engineer')).toEqual([]);
  });

  it('changes nothing when the memory is already as asked', async () => {
    const { store, context } = await withSavedMemory();

    const result = await pin(context, toggle('m1', false));

    expect(result).toEqual({
      applied: false,
      added: [],
      invalidated: [],
      skipped: [],
    });
    expect((await store.versions('m1')).length).toBe(1);
  });

  it('refuses a pin past the budget', async () => {
    const { store, context } = await withSavedMemory(10);

    await expect(pin(context, toggle('m1', true))).rejects.toMatchObject({
      code: 'over_budget',
    });
    expect(await store.pinned('engineer')).toEqual([]);
  });

  it('refuses an unknown id with not_found', async () => {
    const { context } = await withSavedMemory();

    await expect(pin(context, toggle('ghost', true))).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
