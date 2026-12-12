import { describe, expect, it } from 'vitest';
import { extractionUserMessage } from '../../../../src/extraction/prompt/message.ts';
import type { Memory, Turn } from '../../../../src/memory.ts';

const known: Memory = {
  id: 'm1',
  scope: 's',
  text: 'Deploys on Fridays.',
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 'x', operationId: 'o' },
  validFrom: new Date('2026-01-01'),
};

const message = (turns: Turn[], memories: Memory[] = []) =>
  extractionUserMessage({ turns, known: memories });

describe('extractionUserMessage', () => {
  it('numbers every turn and names the tool of a tool turn', () => {
    const text = message([
      { role: 'user', text: 'Run the tests.' },
      { role: 'tool', tool: 'bash', text: 'yarn test\n3 failed' },
      { role: 'assistant', text: 'Three tests fail.' },
    ]);
    expect(text).toContain('[0] user: Run the tests.');
    expect(text).toContain('[1] tool bash: yarn test\n3 failed');
    expect(text).toContain('[2] assistant: Three tests fail.');
  });

  it('lists known memories by id and kind, or says there are none', () => {
    expect(message([], [known])).toContain(
      '- id m1 (fact): Deploys on Fridays.',
    );
    expect(message([])).toContain(
      '<known_memories>\n(none)\n</known_memories>',
    );
  });

  it('marks the known memories the run was shown', () => {
    const text = extractionUserMessage({
      turns: [],
      known: [known],
      shown: ['m1'],
    });
    expect(text).toContain('- id m1 (fact, shown to this run): Deploys');
  });

  it('states the outcome, or that nobody said', () => {
    const failed = extractionUserMessage({
      turns: [],
      known: [],
      outcome: { result: 'fail', signal: 'cancelled' },
    });
    expect(failed).toContain('<outcome>\nfail: cancelled\n</outcome>');
    expect(message([])).toContain('<outcome>\nunknown\n</outcome>');
  });

  it('dates a turn that has a time, with its weekday', () => {
    const text = message([
      {
        role: 'user',
        text: 'We ship next Friday.',
        at: new Date('2026-03-10T15:00:00Z'),
      },
    ]);
    expect(text).toContain('[0] user (2026-03-10 Tue): We ship next Friday.');
  });

  it('fences the known memories and the conversation as data', () => {
    const text = message([{ role: 'user', text: 'Hi.' }], [known]);
    expect(text).toMatch(/<known_memories>\n- id m1[^\n]+\n<\/known_memories>/);
    expect(text).toMatch(/<conversation>\n\[0\] user: Hi\.\n<\/conversation>/);
  });

  it('cuts a very long turn and marks the cut', () => {
    const text = message([
      { role: 'tool', tool: 'read', text: 'x'.repeat(20_000) },
    ]);
    expect(text.length).toBeLessThan(5_000);
    expect(text).toContain('[truncated]');
  });
});
