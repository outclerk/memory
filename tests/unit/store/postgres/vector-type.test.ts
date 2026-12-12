import { describe, expect, it } from 'vitest';
import {
  toVectorLiteral,
  vectorTypeFor,
} from '../../../../src/store/postgres/vector-type.ts';

describe('vectorTypeFor', () => {
  it.each([
    [1, 'vector(1)', 'vector_cosine_ops'],
    [1536, 'vector(1536)', 'vector_cosine_ops'],
    [2000, 'vector(2000)', 'vector_cosine_ops'],
    [2001, 'halfvec(2001)', 'halfvec_cosine_ops'],
    [3072, 'halfvec(3072)', 'halfvec_cosine_ops'],
    [4000, 'halfvec(4000)', 'halfvec_cosine_ops'],
  ])('stores %i dims as %s', (dims, column, opclass) => {
    expect(vectorTypeFor(dims)).toEqual({ dims, column, opclass });
  });

  it.each([0, -3, 1.5, 4001])('refuses %d dims with invalid_input', (dims) => {
    expect(() => vectorTypeFor(dims)).toThrow(
      expect.objectContaining({ code: 'invalid_input' }),
    );
  });
});

describe('toVectorLiteral', () => {
  it('writes the pgvector text form', () => {
    expect(toVectorLiteral([1, -0.5, 2e-7])).toBe('[1,-0.5,2e-7]');
  });

  it('refuses values pgvector cannot store', () => {
    expect(() => toVectorLiteral([1, Number.NaN])).toThrow(
      expect.objectContaining({ code: 'invalid_input' }),
    );
  });
});
