import type {
  Extraction,
  ExtractionRequest,
  Extractor,
} from '../../../src/extraction/extractor.ts';

/** What a scripted extractor answers: the summary may be left out. */
export type Script = Omit<Extraction, 'summary'> & { summary?: string };

/**
 * An extractor that answers with `respond` and keeps every request it was
 * given, for tests. The summary defaults to "Ran.".
 */
export function scriptedExtractor(
  respond: (request: ExtractionRequest) => Script,
): Extractor & { calls: ExtractionRequest[] } {
  const calls: ExtractionRequest[] = [];
  return {
    calls,
    extract: async (request) => {
      calls.push(request);
      return { summary: 'Ran.', ...respond(request) };
    },
  };
}

/** Nothing to remember. */
export const nothing = (): Script => ({ add: [], invalidate: [] });
