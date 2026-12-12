import { providersFromEnv } from '../src/env.ts';
import { extract } from '../src/extraction/extract.ts';
import type { ExtractionRequest } from '../src/extraction/extractor.ts';
import type { Memory, Turn } from '../src/memory.ts';

/** An en or em dash, from code points so this file holds neither. */
const DASH = new RegExp(
  `[${String.fromCodePoint(0x2013)}${String.fromCodePoint(0x2014)}]`,
);

/** Whether any text holds an em or en dash. */
export const hasDash = (texts: readonly string[]): boolean =>
  texts.some((text) => DASH.test(text));

/** A known memory, as the store would hand it to `extract`. */
export const known = (id: string, text: string): Memory => ({
  id,
  scope: 'eval',
  text,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 'eval', operationId: `op-${id}` },
  validFrom: new Date('2026-01-01'),
});

/**
 * Runs the real extractor through `extract`, as `capture` does, and returns
 * what it would apply, with the added texts on their own for matching.
 */
export async function remember(
  turns: readonly Turn[],
  knownMemories: readonly Memory[] = [],
  run: Omit<ExtractionRequest, 'turns' | 'known'> = {},
) {
  const { extractor } = providersFromEnv();
  if (!extractor) throw new Error('The environment picked no extractor.');
  const result = await extract({
    turns,
    known: knownMemories,
    ...run,
    extractor,
  });
  return { ...result, texts: result.add.map((item) => item.text) };
}
