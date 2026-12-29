import { MemoryError } from '../error.ts';

/** Throws invalid_input unless `limit` is a positive whole number. */
export function assertLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new MemoryError(
      'invalid_input',
      `limit must be a positive whole number, got ${limit}.`,
    );
  }
}
