import { MemoryError } from '../error.ts';

export type Embedder = {
  /** Names the model, so stored vectors can be tied to the model that made them. */
  readonly id: string;
  readonly dims?: number;
  embed(texts: readonly string[]): Promise<number[][]>;
};

/** Cosine similarity in [-1, 1]. A zero vector scores 0 against anything. */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length !== b.length) {
    throw new MemoryError(
      'dimension_mismatch',
      `Cannot compare vectors of ${a.length} and ${b.length} dimensions.`,
    );
  }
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
