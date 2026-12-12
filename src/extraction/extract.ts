import { MemoryError } from '../error.ts';
import type { Memory, Turn } from '../memory.ts';
import {
  type Extraction,
  type ExtractionAdd,
  type ExtractionInvalidate,
  type Extractor,
  extractionSchema,
} from './extractor.ts';

export type RejectionReason =
  | 'empty_text'
  | 'bad_turns'
  | 'unknown_id'
  | 'duplicate';

/** An item the extractor proposed and `extract` refused, kept so callers can log it. */
export type Rejection =
  | { kind: 'add'; item: ExtractionAdd; reason: RejectionReason }
  | { kind: 'invalidate'; item: ExtractionInvalidate; reason: RejectionReason };

export type ExtractResult = Extraction & {
  readonly rejected: readonly Rejection[];
};

export type ExtractInput = {
  turns: readonly Turn[];
  known: readonly Memory[];
  extractor: Extractor;
};

/**
 * Asks the extractor what to remember from these turns, and returns only
 * what can be applied: adds with text and a real turn range, and changes to
 * memories that exist. Nothing is written.
 */
export async function extract(input: ExtractInput): Promise<ExtractResult> {
  if (input.turns.length === 0)
    return { add: [], invalidate: [], rejected: [] };
  const raw = await callExtractor(input);
  const parsed = extractionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MemoryError(
      'invalid_extraction',
      'The extractor returned an unexpected shape.',
      {
        cause: parsed.error,
      },
    );
  }
  const knownIds = new Set(input.known.map((m) => m.id));
  const addResult = sortAdds(parsed.data.add, input, knownIds);
  const invalidateResult = sortInvalidations(parsed.data.invalidate, knownIds);
  return {
    add: addResult.kept,
    invalidate: invalidateResult.kept,
    rejected: [...addResult.rejected, ...invalidateResult.rejected],
  };
}

async function callExtractor({
  turns,
  known,
  extractor,
}: ExtractInput): Promise<unknown> {
  try {
    return await extractor.extract(turns, known);
  } catch (cause) {
    throw new MemoryError('extractor_failed', 'The extractor failed.', {
      cause,
    });
  }
}

const withTrimmedText = (item: ExtractionAdd): ExtractionAdd => ({
  ...item,
  text: item.text.trim(),
});

/** Case and spacing do not make two memories different. */
const sameTextKey = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, ' ').trim();

function sortAdds(
  adds: readonly ExtractionAdd[],
  { turns, known }: ExtractInput,
  knownIds: ReadonlySet<string>,
) {
  const seenTexts = new Set(known.map((m) => sameTextKey(m.text)));
  const kept: ExtractionAdd[] = [];
  const rejected: Rejection[] = [];
  for (const item of adds) {
    const trimmed = withTrimmedText(item);
    const reason = addRejection(trimmed, turns.length, knownIds, seenTexts);
    if (reason) {
      rejected.push({ kind: 'add', item, reason });
      continue;
    }
    seenTexts.add(sameTextKey(trimmed.text));
    kept.push(trimmed);
  }
  return { kept, rejected };
}

function addRejection(
  { text, turns: [from, to], supersedes }: ExtractionAdd,
  turnCount: number,
  knownIds: ReadonlySet<string>,
  seenTexts: ReadonlySet<string>,
): RejectionReason | undefined {
  if (text === '') return 'empty_text';
  if (from > to || to >= turnCount) return 'bad_turns';
  if (supersedes !== undefined && !knownIds.has(supersedes))
    return 'unknown_id';
  if (seenTexts.has(sameTextKey(text))) return 'duplicate';
  return undefined;
}

function sortInvalidations(
  items: readonly ExtractionInvalidate[],
  knownIds: ReadonlySet<string>,
) {
  const done = new Set<string>();
  const kept: ExtractionInvalidate[] = [];
  const rejected: Rejection[] = [];
  for (const item of items) {
    const reason = !knownIds.has(item.id)
      ? 'unknown_id'
      : done.has(item.id)
        ? 'duplicate'
        : undefined;
    if (reason) {
      rejected.push({ kind: 'invalidate', item, reason });
      continue;
    }
    done.add(item.id);
    kept.push(item);
  }
  return { kept, rejected };
}
