import { MemoryError } from '../error.ts';

export type Embedder = {
  /** Names the model, so stored vectors can be tied to the model that made them. */
  readonly id: string;
  readonly dims?: number;
  /**
   * Below this similarity, this model's results are unrelated. Used by recall
   * unless `createMemory` sets its own. Default 0.5.
   */
  readonly minSimilarity?: number;
  embed(texts: readonly string[]): Promise<number[][]>;
};

const PROBE_TEXT = 'dimension probe';

/**
 * How many dimensions the embedder's vectors have: as declared, or else
 * measured with one call to the model.
 */
export async function resolveDims(embedder: Embedder): Promise<number> {
  const dims =
    embedder.dims ?? (await embedder.embed([PROBE_TEXT]))[0]?.length ?? 0;
  if (!Number.isInteger(dims) || dims < 1) {
    throw new MemoryError(
      'invalid_input',
      `Embedder ${embedder.id} gives vectors of ${dims} dimensions; expected a positive whole number.`,
    );
  }
  return dims;
}

/** Throws dimension_mismatch unless `vector` has exactly `dims` values. */
export function assertDims(vector: readonly number[], dims: number): void {
  if (vector.length !== dims) {
    throw new MemoryError(
      'dimension_mismatch',
      `Expected a vector of ${dims} dimensions, got ${vector.length}.`,
    );
  }
}

/** Cosine similarity in [-1, 1]. A zero vector scores 0 against anything. */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  assertDims(b, a.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const norm = Math.sqrt(normA) * Math.sqrt(normB);
  return norm === 0 ? 0 : dot / norm;
}
