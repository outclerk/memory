import { type ExtractResult, extract } from '../extraction/extract.ts';
import type { Extractor } from '../extraction/extractor.ts';
import type { Turn, TurnRange } from '../memory.ts';
import {
  alreadyApplied,
  assertNonEmpty,
  type CommitResult,
  commit,
  type WriteContext,
} from './commit.ts';

/** Turns read per capture. Older turns of a long session are left out. */
export const DEFAULT_MAX_TURNS = 40;
/** Known memories shown to the extractor, closest to the turns first. */
export const DEFAULT_KNOWN_LIMIT = 20;

export type CaptureContext = WriteContext & {
  readonly extractor: Extractor;
  readonly maxTurns?: number;
  readonly knownLimit?: number;
};

export type CaptureInput = {
  readonly scope: string;
  readonly session: string;
  readonly operationId: string;
  readonly turns: readonly Turn[];
};

export type CaptureResult = CommitResult & {
  /** What the extractor proposed and `extract` refused, for logging. */
  readonly rejected: ExtractResult['rejected'];
};

const NOTHING: CaptureResult = {
  applied: false,
  added: [],
  invalidated: [],
  skipped: [],
  rejected: [],
};

/**
 * Reads a conversation and commits what is worth remembering. Safe to retry
 * with the same operationId: a repeat makes no model calls and no changes.
 */
export async function capture(
  context: CaptureContext,
  input: CaptureInput,
): Promise<CaptureResult> {
  assertNonEmpty({ scope: input.scope, operationId: input.operationId });
  if (await alreadyApplied(context.store, input)) return NOTHING;
  const offset = Math.max(
    0,
    input.turns.length - (context.maxTurns ?? DEFAULT_MAX_TURNS),
  );
  const turns = input.turns.slice(offset);
  if (turns.length === 0) return NOTHING;

  const known = await knownMemories(context, input.scope, turns);
  const extraction = await extract({
    turns,
    known,
    extractor: context.extractor,
  });
  const result = await commit(context, {
    scope: input.scope,
    session: input.session,
    operationId: input.operationId,
    by: 'extraction',
    add: extraction.add.map((a) => ({
      text: a.text,
      turns: shift(a.turns, offset),
      ...(a.supersedes ? { supersedes: a.supersedes } : {}),
    })),
    invalidate: extraction.invalidate.map((i) => i.id),
  });
  return { ...result, rejected: extraction.rejected };
}

/** The valid memories nearest to what the turns talk about. */
async function knownMemories(
  context: CaptureContext,
  scope: string,
  turns: readonly Turn[],
) {
  const [embedding] = await context.embedder.embed([
    turns.map((t) => t.text).join('\n'),
  ]);
  if (!embedding) return [];
  const hits = await context.store.search({
    scope,
    embedding,
    limit: context.knownLimit ?? DEFAULT_KNOWN_LIMIT,
  });
  return hits.map((hit) => hit.memory);
}

/** Turn ranges from the slice the extractor saw, back to the caller's turns. */
const shift = ([from, to]: TurnRange, offset: number): TurnRange => [
  from + offset,
  to + offset,
];
