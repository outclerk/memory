import type { Embedder } from '../embedding/embedder.ts';

/**
 * Below this, a memory is unrelated. Measured 2026-12-11 with bge-m3:
 * related questions scored 0.55 to 0.72, unrelated ones 0.42 at best.
 */
export const DEFAULT_MIN_SIMILARITY = 0.5;

/**
 * The lowest similarity a search result may have: the app's own setting, or
 * the embedder's, or the default. Models score on different scales.
 */
export function similarityFloor({
  minSimilarity,
  embedder,
}: {
  readonly minSimilarity?: number;
  readonly embedder: Embedder;
}): number {
  return minSimilarity ?? embedder.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
}
