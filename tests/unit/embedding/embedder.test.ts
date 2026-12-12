import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '../../../src/embedding/embedder.ts';

describe('cosineSimilarity', () => {
  it.each([
    ['identical', [1, 2, 3], [1, 2, 3], 1],
    ['opposite', [1, 0], [-1, 0], -1],
    ['orthogonal', [1, 0], [0, 1], 0],
    ['a zero vector', [0, 0], [1, 1], 0],
  ])('scores %s vectors', (_, a, b, expected) => {
    expect(cosineSimilarity(a, b)).toBeCloseTo(expected);
  });

  it('throws dimension_mismatch on vectors of different sizes', () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(
      expect.objectContaining({ code: 'dimension_mismatch' }),
    );
  });
});
