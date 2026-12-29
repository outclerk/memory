import { describe, expect, it } from 'vitest';
import { createMemory } from '../../src/create.ts';
import type { ScopedMemory } from '../../src/scoped.ts';
import { createInMemoryStore } from '../../src/store/in-memory.ts';
import { wordEmbedder } from './embedding/words.ts';
import { nothing, scriptedExtractor } from './extraction/scripted.ts';

const TEA = 'Drinks green tea.';
const COFFEE = 'Drinks black coffee.';
const turns = [{ role: 'user' as const, text: 'Hello there.' }];

/** Two scopes that share a session name, with one memory and one run each. */
async function twoScopes() {
  const extractor = scriptedExtractor(nothing);
  const memory = createMemory({
    store: createInMemoryStore({ dims: 64 }),
    embedder: wordEmbedder(),
    extractor,
  });
  const seed = async (name: string, text: string) => {
    const scope = memory.scope(name);
    const session = scope.session('chat');
    const { added } = await session.save({
      operationId: `${name}:save`,
      text,
      kind: 'fact',
    });
    await session.capture({ runId: `${name}:run`, turns });
    return { scope, session, id: added[0]?.id ?? '' };
  };
  const ana = await seed('ana', TEA);
  const ben = await seed('ben', COFFEE);
  return { memory, extractor, ana, ben };
}

const texts = async (scope: ScopedMemory, id: string) =>
  (await scope.history(id)).map((m) => m.text);

describe('scope', () => {
  it('reads and writes its own memories without naming the scope again', async () => {
    const { ana } = await twoScopes();

    const { added } = await ana.session.rewrite({
      id: ana.id,
      text: 'Drinks oolong tea.',
      operationId: 'op-rewrite',
    });
    await ana.session.pin({
      id: added[0]?.id ?? '',
      pinned: true,
      operationId: 'op-pin',
    });

    const hits = await ana.scope.recall({ query: 'oolong tea' });
    expect(hits[0]?.memory).toMatchObject({
      scope: 'ana',
      text: 'Drinks oolong tea.',
      source: { session: 'chat' },
    });
    expect(await ana.scope.pinned()).toHaveLength(1);
    expect(await ana.scope.history(ana.id)).toHaveLength(3);
    expect(await ana.scope.episode('ana:run')).toMatchObject({ scope: 'ana' });
    expect(await ana.scope.episodes()).toHaveLength(1);
    expect(await ana.scope.recallEpisodes({ query: 'ran' })).toHaveLength(1);
  });

  it('answers for an id of another scope as it does for an unknown one', async () => {
    const { ana, ben } = await twoScopes();

    for (const id of [ben.id, 'ghost']) {
      await expect(
        ana.session.rewrite({ id, text: 'Mine now.', operationId: 'op-r' }),
      ).rejects.toMatchObject({
        code: 'not_found',
        message: `No memory ${id}.`,
      });
      await expect(
        ana.session.pin({ id, pinned: true, operationId: 'op-p' }),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(await ana.scope.history(id)).toEqual([]);
      expect(await ana.scope.forget({ id })).toBe(0);
    }
    expect(await ana.scope.episode('ben:run')).toBeUndefined();
    expect(await texts(ben.scope, ben.id)).toEqual([COFFEE]);
  });

  it('forgets a session in its own scope only', async () => {
    const { ana, ben } = await twoScopes();

    expect(await ana.scope.forget({ session: 'chat' })).toBe(1);

    expect(await ana.scope.history(ana.id)).toEqual([]);
    expect(await ana.scope.episodes()).toEqual([]);
    expect(await texts(ben.scope, ben.id)).toEqual([COFFEE]);
    expect(await ben.scope.episodes()).toHaveLength(1);
  });

  it('forgets one memory, or everything in the scope', async () => {
    const { ana, ben } = await twoScopes();

    expect(await ana.scope.forget({ id: ana.id })).toBe(1);
    expect(await ana.scope.episodes()).toHaveLength(1);
    expect(await ben.scope.forgetAll()).toBe(1);
    expect(await ben.scope.episodes()).toEqual([]);
    expect(await ana.scope.episodes()).toHaveLength(1);
  });

  it('never widens a forget that names nothing', async () => {
    const { ana } = await twoScopes();

    for (const target of [{}, { id: undefined }, { scope: 'ben' }]) {
      await expect(
        ana.scope.forget(target as unknown as { id: string }),
      ).rejects.toMatchObject({ code: 'invalid_input' });
    }
    expect(await texts(ana.scope, ana.id)).toEqual([TEA]);
  });

  it('keeps its scope when untyped input names another', async () => {
    const { ana } = await twoScopes();
    const input = { query: 'black coffee', scope: 'ben' };

    const hits = await ana.scope.recall(input);

    expect(hits.every((hit) => hit.memory.scope === 'ana')).toBe(true);
  });

  it('refuses a blank scope or session', async () => {
    const { memory, ana } = await twoScopes();

    expect(() => memory.scope(' ')).toThrow('scope must not be empty.');
    expect(() => ana.scope.session('')).toThrow('session must not be empty.');
  });
});

describe('capture by runId', () => {
  it('keeps the run as an episode, and a retry makes no model call', async () => {
    const { ana, extractor } = await twoScopes();
    const before = extractor.calls.length;
    const run = { runId: 'run-2', turns };

    expect((await ana.session.capture(run)).applied).toBe(true);
    expect((await ana.session.capture(run)).applied).toBe(false);

    expect(extractor.calls.length).toBe(before + 1);
    expect(await ana.scope.episode('run-2')).toMatchObject({ session: 'chat' });
  });

  it('is not mistaken for a save that used the run id', async () => {
    const { ana } = await twoScopes();
    await ana.session.save({
      operationId: 'run-3',
      text: 'Lives in Lisbon.',
      kind: 'fact',
    });

    const captured = await ana.session.capture({ runId: 'run-3', turns });

    expect(captured.applied).toBe(true);
  });

  it('refuses a blank run id', async () => {
    const { ana } = await twoScopes();

    await expect(
      ana.session.capture({ runId: '', turns }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
