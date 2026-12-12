import { z } from 'zod';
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
};

export type Extractor = {
  extract(
    turns: readonly Turn[],
    known: readonly Memory[],
  ): Promise<Extraction>;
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
});
