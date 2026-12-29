/**
 * One step of a conversation, as handed to `capture`: a message, or a tool
 * the agent called with what came back.
 */
export type Turn = {
  readonly role: 'user' | 'assistant' | 'tool';
  readonly text: string;
  /** For a tool turn: the tool's name. */
  readonly tool?: string;
  readonly at?: Date;
};

/** Inclusive indexes into the turns of one capture. */
export type TurnRange = readonly [from: number, to: number];

export type MemorySource = {
  readonly by: 'extraction' | 'direct';
  readonly session: string;
  readonly operationId: string;
  readonly turns?: TurnRange;
};

/**
 * What a memory is. A `fact` says what is true ("The project uses yarn.").
 * A `lesson` says what to do, with its context in the text ("When scraping
 * example.com, use the browser.").
 */
export type MemoryKind = 'fact' | 'lesson';

export const MEMORY_KINDS: readonly MemoryKind[] = ['fact', 'lesson'];

/**
 * One memory, at one version. A rewrite never edits a memory: it marks this
 * version invalid and adds a new one that `supersedes` it.
 */
export type Memory = {
  readonly id: string;
  /** Opaque to the lib. The app decides what a scope means. */
  readonly scope: string;
  readonly text: string;
  readonly kind: MemoryKind;
  /**
   * How it is read, apart from what it is: a pinned memory is meant for
   * every prompt in its scope (`pinned`), the rest are recalled by meaning.
   */
  readonly pinned: boolean;
  readonly source: MemorySource;
  readonly validFrom: Date;
  readonly invalidAt?: Date;
  /** The operationId of the write that invalidated this version. */
  readonly invalidatedBy?: string;
  /** The id of the version this one replaced. */
  readonly supersedes?: string;
};

/** Whether something belongs to `scope`. Without `scope`: always. */
export function isInScope(
  item: { readonly scope: string },
  scope?: string,
): boolean {
  return scope === undefined || item.scope === scope;
}

/** Whether a version held at `asOf`. Without `asOf`: whether it holds now. */
export function isValidAt(memory: Memory, asOf?: Date): boolean {
  if (asOf === undefined) return memory.invalidAt === undefined;
  if (memory.validFrom > asOf) return false;
  return memory.invalidAt === undefined || memory.invalidAt > asOf;
}

/**
 * The chain of versions `id` belongs to, oldest first, found by following
 * `supersedes` back and forward. Empty when `id` is unknown.
 */
export function versionChain<T extends Memory>(
  memories: ReadonlyMap<string, T>,
  id: string,
): T[] {
  const start = memories.get(id);
  if (!start) return [];
  const successorOf = new Map(
    [...memories.values()]
      .filter((m) => m.supersedes !== undefined)
      .map((m) => [m.supersedes, m] as const),
  );
  const older: T[] = [];
  let back = start.supersedes ? memories.get(start.supersedes) : undefined;
  while (back) {
    older.unshift(back);
    back = back.supersedes ? memories.get(back.supersedes) : undefined;
  }
  const newer: T[] = [];
  let next = successorOf.get(start.id);
  while (next) {
    newer.push(next);
    next = successorOf.get(next.id);
  }
  return [...older, start, ...newer];
}
