import { describe, expect, it } from 'vitest';
import type { Embedder } from '../../../src/embedding/embedder.ts';
import type {
  Extraction,
  Extractor,
} from '../../../src/extraction/extractor.ts';
import type { Memory, Turn } from '../../../src/memory.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { capture } from '../../../src/writes/capture.ts';
import { save } from '../../../src/writes/save.ts';

const DIMS = 64;

/** Each word lands in one bucket, so texts that share words come out close. */
const wordEmbedder: Embedder = {
  id: 'words',
  dims: DIMS,
  embed: async (texts) =>
    texts.map((text) => {
      const vector = new Array<number>(DIMS).fill(0);
      for (const word of text.toLowerCase().match(/\w+/g) ?? []) {
        let h = 0;
        for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
        vector[h % DIMS] = (vector[h % DIMS] ?? 0) + 1;
      }
      return vector;
    }),
};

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
    embedder: wordEmbedder,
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
      add: [{ text: 'Tests need REDIS_URL set.', turns: [1, 2] }],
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
      add: [{ text: 'Tests need REDIS_URL set.', turns: [1, 1] }],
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
      add: [{ text: 'Upgrades run one package at a time.', turns: [0, 3] }],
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
  });

  it('replaces a fact that changed, and keeps the old version in history', async () => {
    const extractor = scriptedExtractor(({ known }) => ({
      add: [
        {
          text: 'Tests run with yarn test:run.',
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
    const versions = await store.versions(current?.id ?? '');
    expect(versions.map((m) => m.text)).toEqual([
      'Tests run with yarn test.',
      'Tests run with yarn test:run.',
    ]);
    expect(versions[0]?.invalidatedBy).toBe('run-1:capture');
  });

  it('reports what the extractor proposed and the library refused', async () => {
    const extractor = scriptedExtractor(() => ({
      add: [{ text: 'From a turn that does not exist.', turns: [0, 99] }],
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
