import { describe, expect, it } from 'vitest';
import { extractionUserMessage } from '../../../../src/extraction/prompt/message.ts';
import type { Memory } from '../../../../src/memory.ts';

const known: Memory = {
  id: 'm1',
  scope: 's',
  text: 'Deploys on Fridays.',
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 'x', operationId: 'o' },
  validFrom: new Date('2026-01-01'),
};

describe('extractionUserMessage', () => {
  it('numbers every turn and names the tool of a tool turn', () => {
    const message = extractionUserMessage(
      [
        { role: 'user', text: 'Run the tests.' },
        { role: 'tool', tool: 'bash', text: 'yarn test\n3 failed' },
        { role: 'assistant', text: 'Three tests fail.' },
      ],
      [],
    );
    expect(message).toContain('[0] user: Run the tests.');
    expect(message).toContain('[1] tool bash: yarn test\n3 failed');
    expect(message).toContain('[2] assistant: Three tests fail.');
  });

  it('lists known memories by id, or says there are none', () => {
    expect(extractionUserMessage([], [known])).toContain(
      '- id m1: Deploys on Fridays.',
    );
    expect(extractionUserMessage([], [])).toContain(
      '<known_memories>\n(none)\n</known_memories>',
    );
  });

  it('dates a turn that has a time, with its weekday', () => {
    const message = extractionUserMessage(
      [
        {
          role: 'user',
          text: 'We ship next Friday.',
          at: new Date('2026-03-10T15:00:00Z'),
        },
      ],
      [],
    );
    expect(message).toContain(
      '[0] user (2026-03-10 Tue): We ship next Friday.',
    );
  });

  it('fences the known memories and the conversation as data', () => {
    const message = extractionUserMessage(
      [{ role: 'user', text: 'Hi.' }],
      [known],
    );
    expect(message).toMatch(
      /<known_memories>\n- id m1: [^\n]+\n<\/known_memories>/,
    );
    expect(message).toMatch(
      /<conversation>\n\[0\] user: Hi\.\n<\/conversation>/,
    );
  });

  it('cuts a very long turn and marks the cut', () => {
    const message = extractionUserMessage(
      [{ role: 'tool', tool: 'read', text: 'x'.repeat(20_000) }],
      [],
    );
    expect(message.length).toBeLessThan(5_000);
    expect(message).toContain('[truncated]');
  });
});
