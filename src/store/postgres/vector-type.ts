import { MemoryError } from '../../error.ts';

/** pgvector's HNSW index limits, per column type. */
const MAX_VECTOR_INDEX_DIMS = 2000;
const MAX_HALFVEC_INDEX_DIMS = 4000;

export type VectorType = {
  readonly dims: number;
  /** The column type, as written in SQL: `vector(1536)`. */
  readonly column: string;
  /** The HNSW operator class for cosine distance on that type. */
  readonly opclass: string;
};

/**
 * Full precision up to 2,000 dims, where pgvector can index it. Above that,
 * half precision, which it indexes up to 4,000.
 */
export function vectorTypeFor(dims: number): VectorType {
  if (!Number.isInteger(dims) || dims < 1 || dims > MAX_HALFVEC_INDEX_DIMS) {
    throw new MemoryError(
      'invalid_input',
      `Cannot index vectors of ${dims} dimensions: pgvector supports 1 to ${MAX_HALFVEC_INDEX_DIMS}.`,
    );
  }
  const base = dims <= MAX_VECTOR_INDEX_DIMS ? 'vector' : 'halfvec';
  return { dims, column: `${base}(${dims})`, opclass: `${base}_cosine_ops` };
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
