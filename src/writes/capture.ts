import type { Outcome } from '../episode.ts';
import { MemoryError } from '../error.ts';
import { type ExtractResult, extract } from '../extraction/extract.ts';
import type { Extractor } from '../extraction/extractor.ts';
import {
  isValidAt,
  type Memory,
  type Turn,
  type TurnRange,
} from '../memory.ts';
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
/** Longest summary made from the task when the extractor gives none. */
const FALLBACK_SUMMARY_CHARS = 200;

export type CaptureContext = WriteContext & {
  readonly extractor: Extractor;
  readonly maxTurns?: number;
  readonly knownLimit?: number;
};

export type CaptureInput = {
  readonly scope: string;
  readonly session: string;
  readonly operationId: string;
  /** The app's id for the run, kept as its episode. One capture per id. */
  readonly episode: string;
  readonly turns: readonly Turn[];
  /** When the run happened. Default: now. */
  readonly at?: Date;
  /** How it turned out, when something outside the agent said so. */
  readonly outcome?: Outcome;
  /** Ids of the memories the run was shown. */
  readonly shown?: readonly string[];
  /**
   * The episode before this one in the session. What it was shown is read
   * too, so when the person corrects it, the memory that misled it can be
   * fixed.
   */
  readonly previous?: string;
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
 * Learns from a run: reads it with the memories it acted on and how it
 * turned out, commits what is worth remembering, and keeps the run as an
 * episode, all in one transaction. Safe to retry with the same operationId:
 * a repeat makes no model calls and no changes.
 */
export async function capture(
  context: CaptureContext,
  input: CaptureInput,
): Promise<CaptureResult> {
  const { scope, session, operationId, episode } = input;
  assertNonEmpty({ scope, operationId, episode });
  if (await alreadyApplied(context.store, input)) return NOTHING;
  if (await context.store.episode(episode)) {
    throw new MemoryError(
      'episode_exists',
      `Episode ${episode} was already captured.`,
    );
  }
  const kept = keptIndexes(
    input.turns.length,
    context.maxTurns ?? DEFAULT_MAX_TURNS,
  );
  const turns = kept.map((i) => input.turns[i] as Turn);
  if (turns.length === 0) return NOTHING;

  const shown = input.shown ?? [];
  const inPlay = [...shown, ...(await shownBefore(context, input))];
  const extraction = await extract({
    turns,
    known: await knownMemories(context, scope, turns, inPlay),
    shown: inPlay,
    ...(input.outcome ? { outcome: input.outcome } : {}),
    extractor: context.extractor,
  });
  const summary = extraction.summary || fallbackSummary(input.turns);
  const [summaryVector] = await context.embedder.embed([summary]);
  if (!summaryVector) {
    throw new MemoryError(
      'embedder_failed',
      `Embedder ${context.embedder.id} returned no vector for the summary.`,
    );
  }
  const result = await commit(context, {
    scope,
    session,
    operationId,
    by: 'extraction',
    // No pin: capture never pins, and a new version keeps the old one's.
    add: extraction.add.map((a) => ({
      text: a.text,
      kind: a.kind,
      turns: toCallerTurns(a.turns, kept),
      ...(a.supersedes ? { supersedes: a.supersedes } : {}),
    })),
    invalidate: extraction.invalidate.map((i) => i.id),
    also: (tx, now) =>
      tx.insertEpisode({
        id: episode,
        scope,
        session,
        at: input.at ?? now,
        summary,
        embedding: summaryVector,
        shown,
        ...(input.outcome ? { outcome: input.outcome } : {}),
      }),
  });
  return { ...result, rejected: extraction.rejected };
}

/** What the previous episode was shown, when it is in the same scope. */
async function shownBefore(
  { store }: CaptureContext,
  { previous, scope }: CaptureInput,
): Promise<readonly string[]> {
  if (previous === undefined) return [];
  const found = await store.episode(previous);
  return found?.scope === scope ? found.shown : [];
}

/**
 * The valid memories nearest to what the turns talk about, and the ones in
 * play, so the extractor can correct a memory that misled the agent.
 */
async function knownMemories(
  { store, embedder, knownLimit }: CaptureContext,
  scope: string,
  turns: readonly Turn[],
  inPlay: readonly string[],
): Promise<Memory[]> {
  const text = turns.map((t) => t.text).join('\n');
  const [embedding] = await embedder.embed([text.slice(-KNOWN_QUERY_CHARS)]);
  const hits = embedding
    ? await store.search({
        scope,
        embedding,
        limit: knownLimit ?? DEFAULT_KNOWN_LIMIT,
      })
    : [];
  const nearest = hits.map((hit) => hit.memory);
  const near = new Set(nearest.map((m) => m.id));
  const missing = [...new Set(inPlay)].filter((id) => !near.has(id));
  const extra = await Promise.all(missing.map((id) => store.get(id)));
  const valid = extra.filter(
    (m): m is Memory => m !== undefined && m.scope === scope && isValidAt(m),
  );
  return [...nearest, ...valid];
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

const fallbackSummary = (turns: readonly Turn[]): string =>
  (turns[0]?.text ?? '').slice(0, FALLBACK_SUMMARY_CHARS);
