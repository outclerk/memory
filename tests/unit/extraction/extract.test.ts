import { describe, expect, it, vi } from 'vitest';
import { MemoryError } from '../../../src/error.ts';
import { extract } from '../../../src/extraction/extract.ts';
import type {
  Extraction,
  ExtractionAdd,
  Extractor,
} from '../../../src/extraction/extractor.ts';
import type { Memory, Turn } from '../../../src/memory.ts';

/** An extractor that always proposes `result`, summed up as "Ran." by default. */
const fakeExtractor = (
  result: Omit<Extraction, 'summary'> & { summary?: string },
): Extractor => ({
  extract: async () => ({ summary: 'Ran.', ...result }),
});

const turns: Turn[] = [
  { role: 'user', text: 'I moved to Lisbon last month.' },
  { role: 'assistant', text: 'Noted. How is Lisbon?' },
  { role: 'user', text: 'Great. I prefer tea over coffee now.' },
];

const known = (id: string, text: string): Memory => ({
  id,
  scope: 's',
  text,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 'old', operationId: 'op-old' },
  validFrom: new Date('2026-01-01'),
});

const fact = (item: Omit<ExtractionAdd, 'kind'>): ExtractionAdd => ({
  ...item,
  kind: 'fact',
});

const knownMemories = [
  known('m1', 'Lives in Porto.'),
  known('m2', 'Likes tea.'),
];

describe('extract', () => {
  it('passes the whole request to the extractor', async () => {
    const extractor = fakeExtractor({ add: [], invalidate: [] });
    const spy = vi.spyOn(extractor, 'extract');
    const outcome = { result: 'fail', signal: 'cancelled' } as const;
    await extract({
      turns,
      known: knownMemories,
      shown: ['m2'],
      outcome,
      extractor,
    });
    expect(spy).toHaveBeenCalledWith({
      turns,
      known: knownMemories,
      shown: ['m2'],
      outcome,
    });
  });

  it('returns the summary, trimmed', async () => {
    const extractor = fakeExtractor({
      add: [],
      invalidate: [],
      summary: '  Moved to Lisbon; tea now. ',
    });
    const result = await extract({ turns, known: [], extractor });
    expect(result.summary).toBe('Moved to Lisbon; tea now.');
  });

  it('returns valid adds and invalidations with nothing rejected', async () => {
    const extractor = fakeExtractor({
      add: [
        {
          text: '  Lives in Lisbon. ',
          kind: 'fact',
          turns: [0, 0],
          supersedes: 'm1',
        },
      ],
      invalidate: [{ id: 'm1', reason: 'moved' }],
    });
    const result = await extract({ turns, known: knownMemories, extractor });
    expect(result).toEqual({
      add: [
        {
          text: 'Lives in Lisbon.',
          kind: 'fact',
          turns: [0, 0],
          supersedes: 'm1',
        },
      ],
      invalidate: [{ id: 'm1', reason: 'moved' }],
      summary: 'Ran.',
      rejected: [],
    });
  });

  it('skips the extractor when there are no turns', async () => {
    const extractor = fakeExtractor({ add: [], invalidate: [] });
    const spy = vi.spyOn(extractor, 'extract');
    const result = await extract({ turns: [], known: [], extractor });
    expect(spy).not.toHaveBeenCalled();
    expect(result).toEqual({
      add: [],
      invalidate: [],
      summary: '',
      rejected: [],
    });
  });

  it.each([
    ['empty text', fact({ text: '   ', turns: [0, 0] }), 'empty_text'],
    [
      'a range past the last turn',
      fact({ text: 'x', turns: [1, 3] }),
      'bad_turns',
    ],
    ['a reversed range', fact({ text: 'x', turns: [2, 1] }), 'bad_turns'],
    [
      'an unknown supersedes id',
      fact({ text: 'x', turns: [0, 0], supersedes: 'nope' }),
      'unknown_id',
    ],
    [
      'a copy of a known memory',
      fact({ text: 'likes  TEA.', turns: [2, 2] }),
      'duplicate',
    ],
  ] as const)('rejects an add with %s', async (_, item, reason) => {
    const extractor = fakeExtractor({ add: [item], invalidate: [] });
    const result = await extract({ turns, known: knownMemories, extractor });
    expect(result.add).toEqual([]);
    expect(result.rejected).toEqual([{ kind: 'add', item, reason }]);
  });

  it('rejects the second of two identical adds', async () => {
    const item = fact({ text: 'Drinks tea daily.', turns: [2, 2] });
    const extractor = fakeExtractor({ add: [item, item], invalidate: [] });
    const result = await extract({ turns, known: knownMemories, extractor });
    expect(result.add).toEqual([item]);
    expect(result.rejected).toEqual([
      { kind: 'add', item, reason: 'duplicate' },
    ]);
  });

  it('rejects invalidations of unknown or repeated ids', async () => {
    const extractor = fakeExtractor({
      add: [],
      invalidate: [
        { id: 'm2', reason: 'a' },
        { id: 'm2', reason: 'b' },
        { id: 'ghost', reason: 'c' },
      ],
    });
    const result = await extract({ turns, known: knownMemories, extractor });
    expect(result.invalidate).toEqual([{ id: 'm2', reason: 'a' }]);
    expect(result.rejected).toEqual([
      {
        kind: 'invalidate',
        item: { id: 'm2', reason: 'b' },
        reason: 'duplicate',
      },
      {
        kind: 'invalidate',
        item: { id: 'ghost', reason: 'c' },
        reason: 'unknown_id',
      },
    ]);
  });

  it.each([
    ['a malformed result', { add: 'nope' }],
    [
      'an add with no kind',
      { add: [{ text: 'x', turns: [0, 0] }], invalidate: [] },
    ],
    [
      'an add of an unknown kind',
      { add: [{ text: 'x', kind: 'rule', turns: [0, 0] }], invalidate: [] },
    ],
  ])('throws invalid_extraction on %s', async (_, raw) => {
    const extractor = { extract: async () => raw as never };
    await expect(
      extract({ turns, known: [], extractor }),
    ).rejects.toMatchObject({
      name: 'MemoryError',
      code: 'invalid_extraction',
    });
  });

  it('wraps an extractor failure as extractor_failed with the cause', async () => {
    const cause = new Error('rate limited');
    const extractor = { extract: async () => Promise.reject(cause) };
    const error = await extract({ turns, known: [], extractor }).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(MemoryError);
    expect(error).toMatchObject({ code: 'extractor_failed', cause });
  });
});
