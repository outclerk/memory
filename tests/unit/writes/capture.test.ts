import { describe, expect, it } from 'vitest';
import type {
  Extraction,
  Extractor,
} from '../../../src/extraction/extractor.ts';
import type { Memory, Turn } from '../../../src/memory.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { capture } from '../../../src/writes/capture.ts';
import { save } from '../../../src/writes/save.ts';
import { wordEmbedder } from '../embedding/words.ts';

const DIMS = 64;

type Call = { turns: readonly Turn[]; known: readonly Memory[] };

/** An extractor that answers with `respond` and keeps what it was shown. */
function scriptedExtractor(
  respond: (call: Call) => Extraction,
): Extractor & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    extract: async (turns, known) => {
      calls.push({ turns, known });
      return respond({ turns, known });
    },
  };
}

const setup = (extractor: Extractor, maxTurns?: number) => {
  const store = createInMemoryStore({ dims: DIMS });
  const context = {
    store,
    embedder: wordEmbedder(DIMS),
    extractor,
    ...(maxTurns ? { maxTurns } : {}),
  };
  return { store, context };
};

const run = (turns: Turn[], operationId = 'run-1:capture') => ({
  scope: 'engineer',
  session: 'run-1',
  operationId,
  turns,
});

const buildRun: Turn[] = [
  { role: 'user', text: 'Fix the failing build.' },
  {
    role: 'tool',
    tool: 'bash',
    text: 'yarn test\nError: REDIS_URL is not set',
  },
  { role: 'assistant', text: 'The tests need Redis. Set REDIS_URL.' },
];

describe('capture', () => {
  it('shows tool calls to the extractor and keeps what it learns from them', async () => {
    const extractor = scriptedExtractor(() => ({
      add: [{ text: 'Tests need REDIS_URL set.', kind: 'fact', turns: [1, 2] }],
      invalidate: [],
    }));
    const { store, context } = setup(extractor);

    const result = await capture(context, run(buildRun));

    expect(extractor.calls[0]?.turns).toEqual(buildRun);
    expect(result.added).toMatchObject([
      {
        text: 'Tests need REDIS_URL set.',
        scope: 'engineer',
        source: {
          by: 'extraction',
          session: 'run-1',
          operationId: 'run-1:capture',
          turns: [1, 2],
        },
      },
    ]);
    expect((await store.valid('engineer')).map((m) => m.text)).toEqual([
      'Tests need REDIS_URL set.',
    ]);
  });

  it('does nothing on a retry: no model call, no change', async () => {
    const extractor = scriptedExtractor(() => ({
      add: [{ text: 'Tests need REDIS_URL set.', kind: 'fact', turns: [1, 1] }],
      invalidate: [],
    }));
    const { store, context } = setup(extractor);

    await capture(context, run(buildRun));
    const retry = await capture(context, run(buildRun));

    expect(retry.applied).toBe(false);
    expect(extractor.calls).toHaveLength(1);
    expect(await store.valid('engineer')).toHaveLength(1);
  });

  it('keeps the task and the latest turns of a long run, in the caller numbering', async () => {
    const turns: Turn[] = [
      { role: 'user', text: 'Upgrade the dependencies.' },
      ...Array.from({ length: 9 }, (_, i) => ({
        role: 'tool' as const,
        tool: 'bash',
        text: `step ${i + 1}`,
      })),
    ];
    const extractor = scriptedExtractor(() => ({
      add: [
        {
          text: 'Upgrades run one package at a time.',
          kind: 'lesson',
          turns: [0, 3],
        },
      ],
      invalidate: [],
    }));
    const { context } = setup(extractor, 4);

    const result = await capture(context, run(turns));

    expect(extractor.calls[0]?.turns.map((t) => t.text)).toEqual([
      'Upgrade the dependencies.',
      'step 7',
      'step 8',
      'step 9',
    ]);
    expect(result.added[0]?.source.turns).toEqual([0, 9]);
    expect(result.added[0]).toMatchObject({ kind: 'lesson', pinned: false });
  });

  it('replaces a fact that changed, and keeps the old version in history', async () => {
    const extractor = scriptedExtractor(({ known }) => ({
      add: [
        {
          text: 'Tests run with yarn test:run.',
          kind: 'fact',
          turns: [1, 1],
          supersedes: known[0]?.id ?? 'missing',
        },
      ],
      invalidate: [],
    }));
    const { store, context } = setup(extractor);
    const saved = await save(context, {
      scope: 'engineer',
      session: 'run-0',
      operationId: 'run-0:save',
      text: 'Tests run with yarn test.',
      kind: 'fact',
      pinned: true,
    });
    const old = saved.added[0];

    const result = await capture(
      context,
      run([
        { role: 'user', text: 'Run the tests.' },
        { role: 'tool', tool: 'bash', text: 'yarn test:run\nall passed' },
      ]),
    );

    const [current] = result.added;
    expect(current?.supersedes).toBe(old?.id);
    // A pinned fact that changes stays pinned: capture never pins or unpins.
    expect(current?.pinned).toBe(true);
    const versions = await store.versions(current?.id ?? '');
    expect(versions.map((m) => m.text)).toEqual([
      'Tests run with yarn test.',
      'Tests run with yarn test:run.',
    ]);
    expect(versions[0]?.invalidatedBy).toBe('run-1:capture');
  });

  it('reports what the extractor proposed and the library refused', async () => {
    const extractor = scriptedExtractor(() => ({
      add: [
        {
          text: 'From a turn that does not exist.',
          kind: 'fact',
          turns: [0, 99],
        },
      ],
      invalidate: [],
    }));
    const { context } = setup(extractor);

    const result = await capture(context, run(buildRun));

    expect(result.added).toEqual([]);
    expect(result.rejected).toMatchObject([
      { kind: 'add', reason: 'bad_turns' },
    ]);
  });
});
