import { z } from 'zod';
import type { Outcome } from '../episode.ts';
import {
  MEMORY_KINDS,
  type Memory,
  type MemoryKind,
  type Turn,
  type TurnRange,
} from '../memory.ts';

export type ExtractionAdd = {
  readonly text: string;
  readonly kind: MemoryKind;
  readonly turns: TurnRange;
  readonly supersedes?: string;
};

export type ExtractionInvalidate = {
  readonly id: string;
  readonly reason: string;
};

export type Extraction = {
  readonly add: readonly ExtractionAdd[];
  readonly invalidate: readonly ExtractionInvalidate[];
  /** One or two sentences: what was asked and what was done. */
  readonly summary: string;
};

/** What the extractor reads about one run. */
export type ExtractionRequest = {
  readonly turns: readonly Turn[];
  readonly known: readonly Memory[];
  /** Ids among `known` the run was shown: the memories it acted on. */
  readonly shown?: readonly string[];
  readonly outcome?: Outcome;
};

export type Extractor = {
  extract(request: ExtractionRequest): Promise<Extraction>;
};

const turnIndex = z.number().int().nonnegative();

/**
 * The shape an extractor must return. Checked on every result, because an
 * extractor is usually a model, and its output is untrusted.
 */
export const extractionSchema = z.object({
  add: z.array(
    z.object({
      text: z.string(),
      kind: z.enum(MEMORY_KINDS as [MemoryKind, ...MemoryKind[]]),
      turns: z.tuple([turnIndex, turnIndex]),
      supersedes: z.string().optional(),
    }),
  ),
  invalidate: z.array(z.object({ id: z.string(), reason: z.string() })),
  summary: z.string(),
});
