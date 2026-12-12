import type { Extraction, Extractor } from '../../extraction/extractor.ts';
import type { Memory, Turn } from '../../memory.ts';

type Respond = (turns: readonly Turn[], known: readonly Memory[]) => Extraction;

/** An extractor that returns a fixed result, or whatever `respond` builds. */
export function fakeExtractor(result: Extraction | Respond): Extractor {
  return {
    extract: async (turns, known) =>
      typeof result === 'function' ? result(turns, known) : result,
  };
}
