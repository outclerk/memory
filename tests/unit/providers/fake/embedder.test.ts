import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '../../../../src/embedding/embedder.ts';
import { fakeEmbedder } from '../../../../src/providers/fake/embedder.ts';

describe('fakeEmbedder', () => {
  it('names itself by its size and returns vectors of that size', async () => {
    const embedder = fakeEmbedder({ dims: 32 });
    const [vector] = await embedder.embed(['hello world']);
    expect(embedder).toMatchObject({ id: 'fake-32', dims: 32 });
    expect(vector).toHaveLength(32);
  });

  it('is deterministic', async () => {
    const embedder = fakeEmbedder();
    const [a, b] = await embedder.embed(['tea is good', 'tea is good']);
    expect(a).toEqual(b);
  });

  it('scores texts that share words above texts that do not', async () => {
    const embedder = fakeEmbedder();
    const [query, near, far] = await embedder.embed([
      'which drink does the user like',
      'the user likes the drink tea',
      'deploys run on fridays',
    ]);
    const nearScore = cosineSimilarity(query ?? [], near ?? []);
    const farScore = cosineSimilarity(query ?? [], far ?? []);
    expect(nearScore).toBeGreaterThan(farScore);
  });
});
