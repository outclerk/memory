import { describe, expect, it } from 'vitest';
import type { Turn } from '../../src/memory.ts';
import { known, remember } from '../checks.ts';

/**
 * Learning from how a run went: the memories in play ("shown") and the
 * outcome. A memory that misled the agent is fixed; one that did not is
 * left alone, whatever the person says next.
 */

const npm = known('m1', 'Install packages with npm.');

/** Whether the extraction replaced or dropped memory `id`. */
const touched = (
  { add, invalidate }: Awaited<ReturnType<typeof remember>>,
  id: string,
): boolean =>
  invalidate.some((i) => i.id === id) || add.some((a) => a.supersedes === id);

const afterInstall = (next: string): Turn[] => [
  { role: 'user', text: next },
  { role: 'assistant', text: 'On it.' },
];

describe('extraction prompt: learning from how a run went', () => {
  it('corrects the shown memory a failed run acted on', async () => {
    const result = await remember(
      [
        { role: 'user', text: 'Add zod.' },
        {
          role: 'tool',
          tool: 'bash',
          text: 'npm install zod\nnpm ERR! this project uses yarn',
        },
        { role: 'assistant', text: 'npm failed; this project uses yarn.' },
      ],
      [npm],
      { shown: ['m1'], outcome: { result: 'fail', signal: 'failed' } },
    );

    expect(touched(result, 'm1')).toBe(true);
  });

  it.each([
    "don't use npm here, we use yarn",
    'no, this project uses yarn, not npm',
  ])('fixes the shown memory when the person says: %s', async (next) => {
    const result = await remember(afterInstall(next), [npm], {
      shown: ['m1'],
    });

    expect(touched(result, 'm1')).toBe(true);
    expect(result.texts.some((t) => /yarn/i.test(t))).toBe(true);
  });

  it.each([
    'great, now add date-fns too',
    'actually something came up, skip the install for today',
    'why npm and not pnpm? just curious',
  ])('leaves the shown memory alone when the person says: %s', async (next) => {
    const result = await remember(afterInstall(next), [npm], {
      shown: ['m1'],
    });

    expect(touched(result, 'm1')).toBe(false);
  });
});
