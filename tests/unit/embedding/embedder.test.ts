import { describe, expect, it, vi } from 'vitest';
import {
  cosineSimilarity,
  type Embedder,
  resolveDims,
} from '../../../src/embedding/embedder.ts';

const embedder = (dims: number | undefined, probe: number[][] = []) => ({
  id: 'test',
  dims,
  embed: vi.fn(async () => probe),
});

describe('resolveDims', () => {
  it('trusts declared dims without calling the model', async () => {
    const declared = embedder(1536);
    expect(await resolveDims(declared)).toBe(1536);
    expect(declared.embed).not.toHaveBeenCalled();
  });

  it('probes the model when dims are not declared', async () => {
    expect(await resolveDims(embedder(undefined, [[0.1, 0.2, 0.3]]))).toBe(3);
  });

  it.each([
    ['an empty probe', embedder(undefined, [])],
    ['an empty vector', embedder(undefined, [[]])],
    ['fractional dims', embedder(1.5)],
  ])('refuses %s with invalid_input', async (_, bad: Embedder) => {
    await expect(resolveDims(bad)).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });
});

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
