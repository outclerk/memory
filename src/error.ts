export type MemoryErrorCode =
  | 'invalid_input'
  | 'invalid_extraction'
  | 'extractor_failed'
  | 'embedder_failed'
  | 'dimension_mismatch'
  | 'not_found'
  | 'conflict'
  | 'episode_exists'
  | 'over_budget'
  | 'closed'
  | 'pgvector_missing'
  | 'schema_missing'
  | 'embedder_mismatch';

/** Every failure the lib raises on purpose. Branch on `code`, not `message`. */
export class MemoryError extends Error {
  override readonly name = 'MemoryError';
  readonly code: MemoryErrorCode;

  constructor(
    code: MemoryErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.code = code;
  }
}
