import { describe, expect, it } from 'vitest';
import {
  efSearchFor,
  MAX_EF_SEARCH,
  MIN_EF_SEARCH,
} from '../../../../src/store/postgres/hnsw.ts';

describe('efSearchFor', () => {
  it.each([
    [1, MIN_EF_SEARCH],
    [10, MIN_EF_SEARCH],
    [MIN_EF_SEARCH, MIN_EF_SEARCH],
    [250, 250],
    [MAX_EF_SEARCH, MAX_EF_SEARCH],
    [5000, MAX_EF_SEARCH],
  ])('walks enough of the graph for a limit of %i: %i', (limit, ef) => {
    expect(efSearchFor(limit)).toBe(ef);
  });

  it('starts well above pgvector default of 40', () => {
    expect(MIN_EF_SEARCH).toBeGreaterThanOrEqual(100);
  });
});
