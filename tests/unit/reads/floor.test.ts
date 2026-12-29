import { describe, expect, it } from 'vitest';
import { createMemory } from '../../../src/create.ts';
import type { Embedder } from '../../../src/embedding/embedder.ts';
import { openAICompatible } from '../../../src/providers/openai/index.ts';
import { similarityFloor } from '../../../src/reads/floor.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { tableEmbedder } from '../embedding/words.ts';
import { nothing, scriptedExtractor } from '../extraction/scripted.ts';

/** `query` is 0.45 similar to everything else: under the default cutoff. */
const embedder: Embedder = {
  ...tableEmbedder({ query: [0.45, Math.sqrt(1 - 0.45 ** 2)] }, 2),
  embed: async (texts) =>
    texts.map((t) =>
      t === 'query' ? [0.45, Math.sqrt(1 - 0.45 ** 2)] : [1, 0],
    ),
};
const loose: Embedder = { ...embedder, id: 'loose', minSimilarity: 0.4 };

describe('similarityFloor', () => {
  it.each([
    ['the option', { minSimilarity: 0.7, embedder: loose }, 0.7],
    ['an option of zero', { minSimilarity: 0, embedder: loose }, 0],
    ['the embedder', { embedder: loose }, 0.4],
    ['the default', { embedder }, 0.5],
  ])('comes from %s', (_, context, expected) => {
    expect(similarityFloor(context)).toBe(expected);
  });

  it('holds for memories and episodes, and follows a reembed', async () => {
    const memory = createMemory({
      store: createInMemoryStore({ dims: 2 }),
      embedder,
      extractor: scriptedExtractor(nothing),
    });
    const scope = memory.scope('ana');
    const session = scope.session('chat');
    await session.save({ operationId: 'op', text: 'A fact.', kind: 'fact' });
    await session.capture({
      runId: 'run',
      turns: [{ role: 'user', text: 'Hello.' }],
    });
    const found = async () => [
      (await scope.recall({ query: 'query' })).length,
      (await scope.recallEpisodes({ query: 'query' })).length,
    ];

    expect(await found()).toEqual([0, 0]);
    await memory.reembed({ embedder: loose });
    expect(await found()).toEqual([1, 1]);
  });

  it('can be set on an OpenAI-compatible embedder', () => {
    const options = { model: 'text-embedding-3-small', apiKey: 'test' };

    expect(
      openAICompatible.embedder({ ...options, minSimilarity: 0.3 }),
    ).toMatchObject({ minSimilarity: 0.3 });
    expect(openAICompatible.embedder(options)).not.toHaveProperty(
      'minSimilarity',
    );
  });
});
