import { describe, expect, it, vi } from 'vitest';
import { providersFromEnv } from '../../src/env.ts';
import { MemoryError } from '../../src/error.ts';

describe('providersFromEnv', () => {
  it('builds an embedder and an extractor from whichever key is set', () => {
    const providers = providersFromEnv({ NOVITA_API_KEY: 'k' });
    expect(providers.embedder).toBeDefined();
    expect(typeof providers.extractor?.extract).toBe('function');
  });

  it('extracts with a current OpenAI model by default', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      const content = '{"add": [], "invalidate": [], "summary": "Said hi."}';
      return Response.json({ choices: [{ message: { content } }] });
    });
    try {
      const { extractor } = providersFromEnv({ OPENAI_API_KEY: 'k' });
      await extractor?.extract({
        turns: [{ role: 'user', text: 'Hi.' }],
        known: [],
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(bodies).toMatchObject([{ model: 'gpt-5.4-mini' }]);
  });

  it('refuses an unknown provider by name', () => {
    expect(() => providersFromEnv({ MEMORY_PROVIDER: 'nope' })).toThrow(
      /not one of: openai, novita/,
    );
  });

  it('asks for a key when none is set', () => {
    expect(() => providersFromEnv({})).toThrow(MemoryError);
  });
});
