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

/**
 * Turns read per capture. A long run keeps its first turn, the task, and
 * its latest; the middle is left out.
 */
export const DEFAULT_MAX_TURNS = 60;
/** Text embedded to find known memories: the end of the run, where it lands. */
const KNOWN_QUERY_CHARS = 4_000;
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
  const kept = keptIndexes(
    input.turns.length,
    context.maxTurns ?? DEFAULT_MAX_TURNS,
  );
  const turns = kept.map((i) => input.turns[i] as Turn);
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
    // No pin: capture never pins, and a new version keeps the old one's.
    add: extraction.add.map((a) => ({
      text: a.text,
      kind: a.kind,
      turns: toCallerTurns(a.turns, kept),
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
  const text = turns.map((t) => t.text).join('\n');
  const [embedding] = await context.embedder.embed([
    text.slice(-KNOWN_QUERY_CHARS),
  ]);
  if (!embedding) return [];
  const hits = await context.store.search({
    scope,
    embedding,
    limit: context.knownLimit ?? DEFAULT_KNOWN_LIMIT,
  });
  return hits.map((hit) => hit.memory);
}

/** Which turns the extractor sees: all, or the first and the latest. */
function keptIndexes(count: number, max: number): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  if (count <= max) return all;
  return [0, ...all.slice(count - (max - 1))];
}

/** A range in what the extractor saw, as indexes into the caller's turns. */
const toCallerTurns = (
  [from, to]: TurnRange,
  kept: readonly number[],
): TurnRange => [kept[from] ?? from, kept[to] ?? to];
