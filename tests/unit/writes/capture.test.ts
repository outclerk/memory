import { describe, expect, it } from 'vitest';
import type { Extractor } from '../../../src/extraction/extractor.ts';
import type { Turn } from '../../../src/memory.ts';
import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { capture } from '../../../src/writes/capture.ts';
import { save } from '../../../src/writes/save.ts';
import { testClock, wordEmbedder } from '../embedding/words.ts';
import { nothing, scriptedExtractor } from '../extraction/scripted.ts';

const DIMS = 64;

const setup = (extractor: Extractor, maxTurns?: number) => {
  const store = createInMemoryStore({ dims: DIMS });
  const context = {
    store,
    embedder: wordEmbedder(DIMS),
    extractor,
    now: testClock('2026-12-12T10:00:00Z').now,
    ...(maxTurns ? { maxTurns } : {}),
  };
  return { store, context };
};

const run = (
  turns: Turn[],
  operationId = 'run-1:capture',
  episode = 'run-1',
) => ({
  scope: 'engineer',
  session: 'run-1',
  episode,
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

  it('logs the run as an episode: summary, shown memories, outcome', async () => {
    const extractor = scriptedExtractor(() => ({
      ...nothing(),
      summary: 'Asked to fix the build; it needs REDIS_URL.',
    }));
    const { store, context } = setup(extractor);
    const outcome = { result: 'fail', signal: 'cancelled' } as const;

    await capture(context, { ...run(buildRun), outcome, shown: ['m9'] });

    expect(await store.episode('run-1')).toEqual({
      id: 'run-1',
      scope: 'engineer',
      session: 'run-1',
      at: new Date('2026-12-12T10:00:00Z'),
      summary: 'Asked to fix the build; it needs REDIS_URL.',
      shown: ['m9'],
      outcome,
    });
  });

  it('embeds the episode summary, so the run can be found by meaning', async () => {
    const extractor = scriptedExtractor(() => ({
      ...nothing(),
      summary: 'Asked to fix the build; it needs REDIS_URL.',
    }));
    const { store, context } = setup(extractor);
    await capture(context, run(buildRun));

    const [query] = await context.embedder.embed(['build REDIS_URL']);
    const hits = await store.searchEpisodes({
      scope: 'engineer',
      embedding: query ?? [],
      limit: 1,
    });
    expect(hits.map((h) => h.episode.id)).toEqual(['run-1']);
    expect(hits[0]?.similarity).toBeGreaterThan(0.3);
  });

  it('shows the extractor the outcome and the memories the run acted on', async () => {
    const extractor = scriptedExtractor(nothing);
    const { context } = setup(extractor);
    const saved = await save(context, {
      scope: 'engineer',
      session: 'run-0',
      operationId: 'run-0:save',
      text: 'Install packages with npm.',
      kind: 'lesson',
    });
    const shownId = saved.added[0]?.id ?? '';
    const outcome = { result: 'fail', signal: 'corrected' } as const;

    await capture(context, { ...run(buildRun), outcome, shown: [shownId] });

    const [request] = extractor.calls;
    expect(request?.outcome).toEqual(outcome);
    expect(request?.shown).toEqual([shownId]);
    expect(request?.known.map((m) => m.id)).toContain(shownId);
  });

  it('shows what the previous run acted on, so a correction can fix it', async () => {
    const extractor = scriptedExtractor(({ known, turns }) =>
      turns.some((t) => t.text.includes('yarn')) &&
      known.some((m) => m.text === 'Install packages with npm.')
        ? {
            add: [
              {
                text: 'Install packages with yarn, never npm.',
                kind: 'lesson',
                turns: [0, 0],
                supersedes: known.find((m) => m.kind === 'lesson')?.id,
              },
            ],
            invalidate: [],
          }
        : nothing(),
    );
    const { store, context } = setup(extractor);
    const saved = await save(context, {
      scope: 'engineer',
      session: 'thread-1',
      operationId: 'run-0:save',
      text: 'Install packages with npm.',
      kind: 'lesson',
    });
    const npm = saved.added[0]?.id ?? '';
    await capture(context, {
      ...run([{ role: 'user', text: 'Add zod.' }], 'A:capture', 'A'),
      shown: [npm],
    });

    const result = await capture(context, {
      ...run(
        [{ role: 'user', text: "Don't use npm here, we use yarn." }],
        'B:capture',
        'B',
      ),
      previous: 'A',
    });

    expect(extractor.calls[1]?.shown).toEqual([npm]);
    expect(result.invalidated).toEqual([npm]);
    expect((await store.episode('B'))?.shown).toEqual([]);
  });

  it('refuses a second run under an episode id, before any model call', async () => {
    const extractor = scriptedExtractor(nothing);
    const { context } = setup(extractor);
    await capture(context, run(buildRun, 'op-a'));

    const again = capture(context, run(buildRun, 'op-b'));

    await expect(again).rejects.toMatchObject({ code: 'episode_exists' });
    expect(extractor.calls).toHaveLength(1);
  });
});
