import { MemoryError } from '../../error.ts';

/** pgvector's HNSW index limit for half precision. */
const MAX_HALFVEC_INDEX_DIMS = 4000;

export type VectorType = {
  readonly dims: number;
  /** The column type, as written in SQL: `vector(1536)`. */
  readonly column: string;
  /** The HNSW operator class for cosine distance on that type. */
  readonly opclass: string;
};

/**
 * Half precision at every size. It halves the storage and the HNSW index
 * that must stay in memory, at a recall cost too small to measure for
 * embeddings, and pgvector indexes it up to 4,000 dims.
 */
export function vectorTypeFor(dims: number): VectorType {
  if (!Number.isInteger(dims) || dims < 1 || dims > MAX_HALFVEC_INDEX_DIMS) {
    throw new MemoryError(
      'invalid_input',
      `Cannot index vectors of ${dims} dimensions: pgvector supports 1 to ${MAX_HALFVEC_INDEX_DIMS}.`,
    );
  }
  return {
    dims,
    column: `halfvec(${dims})`,
    opclass: 'halfvec_cosine_ops',
  };
}

/** The text form pgvector reads: `[1,0.5,-2]`. */
export function toVectorLiteral(vector: readonly number[]): string {
  if (!vector.every(Number.isFinite)) {
    throw new MemoryError(
      'invalid_input',
      'A vector holds a value that is not a finite number.',
    );
  }
  return `[${vector.join(',')}]`;
}
