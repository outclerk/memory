import { describe, expect, it } from 'vitest';
import { isValidAt, type Memory, versionChain } from '../../src/memory.ts';

const JAN = new Date('2026-01-01');
const FEB = new Date('2026-02-01');
const MAR = new Date('2026-03-01');

const memory = (id: string, overrides: Partial<Memory> = {}): Memory => ({
  id,
  scope: 's',
  text: id,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 'x', operationId: `op-${id}` },
  validFrom: JAN,
  ...overrides,
});

describe('isValidAt', () => {
  const replaced = memory('a', { validFrom: FEB, invalidAt: MAR });

  it.each([
    ['now, once invalidated', replaced, undefined, false],
    ['now, while never invalidated', memory('b'), undefined, true],
    ['before it was valid', replaced, JAN, false],
    ['while it was valid', replaced, new Date('2026-02-15'), true],
    ['at the moment it was invalidated', replaced, MAR, false],
  ])('answers %s', (_, m, asOf, expected) => {
    expect(isValidAt(m, asOf)).toBe(expected);
  });
});

describe('versionChain', () => {
  const chain = new Map(
    [
      memory('v1'),
      memory('v2', { supersedes: 'v1' }),
      memory('v3', { supersedes: 'v2' }),
      memory('other'),
    ].map((m) => [m.id, m] as const),
  );
  const ids = (id: string) => versionChain(chain, id).map((m) => m.id);

  it('walks back and forward from any version, oldest first', () => {
    expect(ids('v1')).toEqual(['v1', 'v2', 'v3']);
    expect(ids('v2')).toEqual(['v1', 'v2', 'v3']);
  });

  it('gives a memory with no versions alone, and nothing for an unknown id', () => {
    expect(ids('other')).toEqual(['other']);
    expect(ids('ghost')).toEqual([]);
  });
});
