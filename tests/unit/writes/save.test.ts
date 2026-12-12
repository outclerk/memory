import { describe, expect, it } from 'vitest';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { save } from '../../../src/writes/save.ts';
import { testClock, wordEmbedder } from '../embedding/words.ts';

const setup = () => {
  const store = createInMemoryStore({ dims: 64 });
  const clock = testClock('2026-03-01T09:00:00Z');
  let n = 0;
  const context = {
    store,
    embedder: wordEmbedder(),
    now: clock.now,
    newId: () => `m${++n}`,
  };
  return { store, context };
};

const input = (text: string, operationId = 'op-1', scope = 'engineer') => ({
  scope,
  session: 'run-1',
  operationId,
  text,
});

describe('save', () => {
  it('keeps the text word for word, trimmed, as a direct memory', async () => {
    const { store, context } = setup();

    const result = await save(context, input('  Deploys go out on Fridays. '));

    expect(result).toMatchObject({
      applied: true,
      invalidated: [],
      skipped: [],
    });
    expect(result.added).toEqual([
      {
        id: 'm1',
        scope: 'engineer',
        text: 'Deploys go out on Fridays.',
        source: { by: 'direct', session: 'run-1', operationId: 'op-1' },
        validFrom: new Date('2026-03-01T09:00:00Z'),
      },
    ]);
    expect(await store.get('m1')).toEqual(result.added[0]);
  });

  it('changes nothing when the same operation is retried', async () => {
    const { store, context } = setup();

    await save(context, input('Deploys go out on Fridays.'));
    const retry = await save(context, input('Something else entirely.'));

    expect(retry).toEqual({
      applied: false,
      added: [],
      invalidated: [],
      skipped: [],
    });
    expect(await store.valid('engineer')).toHaveLength(1);
  });

  it('skips a repeat of a memory already in the scope', async () => {
    const { store, context } = setup();

    await save(context, input('Deploys go out on Fridays.', 'op-1'));
    const repeat = await save(
      context,
      input('deploys go out on fridays', 'op-2'),
    );

    expect(repeat.added).toEqual([]);
    expect(repeat.skipped).toEqual([
      { text: 'deploys go out on fridays', duplicateOf: 'm1' },
    ]);
    expect(await store.valid('engineer')).toHaveLength(1);
  });

  it('saves the same fact in another scope', async () => {
    const { store, context } = setup();

    await save(
      context,
      input('Deploys go out on Fridays.', 'op-1', 'engineer'),
    );
    await save(context, input('Deploys go out on Fridays.', 'op-2', 'team'));

    expect(await store.valid('team')).toHaveLength(1);
  });

  it.each([
    ['empty text', input('   ')],
    ['an empty scope', input('A fact.', 'op-1', ' ')],
    ['an empty operationId', input('A fact.', '')],
  ])('refuses %s and writes nothing', async (_, bad) => {
    const { store, context } = setup();

    await expect(save(context, bad)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(await store.valid('engineer')).toEqual([]);
  });
});
