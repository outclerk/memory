import { randomUUID } from 'node:crypto';
import type { Embedder } from '../embedding/embedder.ts';
import { MemoryError } from '../error.ts';
import type { Memory, MemoryKind, MemorySource, TurnRange } from '../memory.ts';
import type { Store, StoredMemory, StoreWriter } from '../store/contract.ts';
import { assertPinnedBudget } from './budget.ts';

/** A new memory above this similarity to a valid one is a repeat, and skipped. */
export const DEFAULT_DUPLICATE_SIMILARITY = 0.95;

/** What every write needs. `now` and `newId` exist so tests can fix them. */
export type WriteContext = {
  readonly store: Store;
  readonly embedder: Embedder;
  readonly duplicateSimilarity?: number;
  /** Characters of pinned text a scope may hold. See `budget.ts`. */
  readonly pinnedBudgetChars?: number;
  readonly now?: () => Date;
  readonly newId?: () => string;
};

export type ProposedMemory = {
  readonly text: string;
  readonly kind: MemoryKind;
  /** Omitted: the pin of the memory it supersedes, or unpinned. */
  readonly pinned?: boolean;
  readonly turns?: TurnRange;
  /** A valid memory this one replaces. It is invalidated in the same commit. */
  readonly supersedes?: string;
};

export type CommitInput = {
  readonly scope: string;
  readonly session: string;
  readonly operationId: string;
  readonly by: MemorySource['by'];
  readonly add: readonly ProposedMemory[];
  readonly invalidate: readonly string[];
  /** More writes for the same transaction, such as the run's episode. */
  readonly also?: (tx: StoreWriter, now: Date) => Promise<void>;
};

export type CommitResult = {
  /** False when this operationId was already applied: nothing changed. */
  readonly applied: boolean;
  readonly added: readonly Memory[];
  readonly invalidated: readonly string[];
  readonly skipped: readonly { text: string; duplicateOf: string }[];
};

const NOT_APPLIED: CommitResult = {
  applied: false,
  added: [],
  invalidated: [],
  skipped: [],
};

/**
 * The one way memory changes. Every add and invalidation of an operation
 * lands in one transaction under the scope's lock, at most once per
 * operationId, so a retried operation changes nothing.
 */
export async function commit(
  context: WriteContext,
  input: CommitInput,
): Promise<CommitResult> {
  assertNonEmpty({
    scope: input.scope,
    session: input.session,
    operationId: input.operationId,
  });
  if (await alreadyApplied(context.store, input)) return NOT_APPLIED;
  // Embed before taking the lock: a model call must not hold a transaction.
  const embeddings = await context.embedder.embed(input.add.map((a) => a.text));
  if (embeddings.length !== input.add.length) {
    throw new MemoryError(
      'embedder_failed',
      `Embedder ${context.embedder.id} returned ${embeddings.length} vectors for ${input.add.length} texts.`,
    );
  }
  return context.store.write(input.scope, async (tx) => {
    if (await tx.seen(input.operationId)) return NOT_APPLIED;
    const result = await apply(context, input, embeddings, tx);
    await tx.markSeen(input.operationId);
    return result;
  });
}

/** Cheap check outside the transaction, so a retry skips the model calls. */
export function alreadyApplied(
  store: Store,
  { scope, operationId }: Pick<CommitInput, 'scope' | 'operationId'>,
): Promise<boolean> {
  return store.write(scope, (tx) => tx.seen(operationId));
}

async function apply(
  context: WriteContext,
  input: CommitInput,
  embeddings: readonly number[][],
  tx: StoreWriter,
): Promise<CommitResult> {
  const now = (context.now ?? (() => new Date()))();
  const replaced = new Set([
    ...input.invalidate,
    ...input.add.flatMap((a) => (a.supersedes ? [a.supersedes] : [])),
  ]);
  // Decide everything before writing, so a refusal leaves no partial work.
  const { memories, skipped } = await plan(
    context,
    input,
    embeddings,
    replaced,
    now,
  );
  await assertPinnedBudget(
    context.store,
    input.scope,
    memories.filter((m) => m.pinned),
    replaced,
    context.pinnedBudgetChars,
  );
  for (const id of replaced) {
    await tx.invalidate({ id, at: now, by: input.operationId });
  }
  const added: Memory[] = [];
  for (const memory of memories) {
    await tx.insert(memory);
    const { embedding: _, ...plain } = memory;
    added.push(plain);
  }
  await input.also?.(tx, now);
  return { applied: true, added, invalidated: [...replaced], skipped };
}

/** The memories this commit adds, and the repeats it skips. */
async function plan(
  context: WriteContext,
  input: CommitInput,
  embeddings: readonly number[][],
  replaced: ReadonlySet<string>,
  now: Date,
) {
  const memories: StoredMemory[] = [];
  const skipped: { text: string; duplicateOf: string }[] = [];
  for (const [index, proposed] of input.add.entries()) {
    const embedding = embeddings[index] ?? [];
    const duplicateOf = await findDuplicate(
      context,
      input.scope,
      embedding,
      replaced,
    );
    if (duplicateOf) {
      skipped.push({ text: proposed.text, duplicateOf });
      continue;
    }
    const pinned = proposed.pinned ?? (await inheritedPin(context, proposed));
    memories.push(
      newMemory(context, input, { ...proposed, pinned }, embedding, now),
    );
  }
  return { memories, skipped };
}

/** A new version keeps the pin of the one it replaces. */
async function inheritedPin(
  { store }: WriteContext,
  { supersedes }: ProposedMemory,
): Promise<boolean> {
  if (supersedes === undefined) return false;
  return (await store.get(supersedes))?.pinned ?? false;
}

/**
 * A valid memory close enough to count as the same fact. Memories this
 * commit replaces do not count: rewriting a fact in near-identical words is
 * allowed.
 */
async function findDuplicate(
  { store, duplicateSimilarity = DEFAULT_DUPLICATE_SIMILARITY }: WriteContext,
  scope: string,
  embedding: readonly number[],
  replaced: ReadonlySet<string>,
): Promise<string | undefined> {
  const hits = await store.search({
    scope,
    embedding,
    limit: replaced.size + 1,
  });
  return hits.find(
    (hit) =>
      hit.similarity >= duplicateSimilarity && !replaced.has(hit.memory.id),
  )?.memory.id;
}

function newMemory(
  context: WriteContext,
  input: CommitInput,
  proposed: ProposedMemory & { readonly pinned: boolean },
  embedding: readonly number[],
  now: Date,
): StoredMemory {
  const text = proposed.text.trim();
  assertNonEmpty({ text });
  return {
    id: (context.newId ?? randomUUID)(),
    scope: input.scope,
    text,
    kind: proposed.kind,
    pinned: proposed.pinned,
    source: {
      by: input.by,
      session: input.session,
      operationId: input.operationId,
      ...(proposed.turns ? { turns: proposed.turns } : {}),
    },
    validFrom: now,
    ...(proposed.supersedes ? { supersedes: proposed.supersedes } : {}),
    embedding,
  };
}

/** Throws invalid_input naming the first field that is blank. */
export function assertNonEmpty(fields: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(fields)) {
    if (value.trim() === '') {
      throw new MemoryError('invalid_input', `${name} must not be empty.`);
    }
  }
}
