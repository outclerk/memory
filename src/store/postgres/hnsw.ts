/**
 * How far an HNSW search walks the graph. pgvector's default of 40 is
 * tuned for unfiltered search; with a scope filter, recall falls well
 * before that many candidates are seen. Never below the limit asked for.
 */
export const MIN_EF_SEARCH = 100;

/** pgvector's ceiling for `hnsw.ef_search`. */
export const MAX_EF_SEARCH = 1000;

export const efSearchFor = (limit: number): number =>
  Math.min(MAX_EF_SEARCH, Math.max(MIN_EF_SEARCH, Math.ceil(limit)));
