import { describe, expect, it } from 'vitest';
import {
  EXTRACTION_SYSTEM_PROMPT,
  extractionUserMessage,
} from '../../../src/extraction/prompt.ts';
import type { Memory } from '../../../src/memory.ts';

const known: Memory = {
  id: 'm1',
  scope: 's',
  text: 'Deploys on Fridays.',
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
    expect(extractionUserMessage([], [])).toContain('Known memories:\n(none)');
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

describe('EXTRACTION_SYSTEM_PROMPT', () => {
  it('explains tool turns and forbids keeping secrets from them', () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/tool turns/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/never remember secrets/i);
  });
});
