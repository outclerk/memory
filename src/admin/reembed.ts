import { type Embedder, resolveDims } from '../embedding/embedder.ts';
import { MemoryError } from '../error.ts';
import type { Store } from '../store/contract.ts';

const DEFAULT_BATCH_SIZE = 64;
/** Rounds of "fill what arrived, then try to swap" before giving up. */
const MAX_FINISH_ATTEMPTS = 10;

export type ReembedProgress = { readonly done: number };

export type ReembedOptions = {
  readonly embedder: Embedder;
  readonly batchSize?: number;
  readonly onProgress?: (progress: ReembedProgress) => void;
  readonly signal?: AbortSignal;
};

/**
 * Moves every memory, and every episode summary, to a new embedder while recall keeps working on the
 * old vectors. Safe to stop and run again: it resumes where it left off.
 * Run it in the background; the switch happens at the end, in one step.
 */
export async function reembed(
  store: Store,
  options: ReembedOptions,
): Promise<void> {
  const { embedder } = options;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  await store.reembed.begin({
    embedderId: embedder.id,
    dims: await resolveDims(embedder),
  });
  let done = 0;
  for (let attempt = 1; attempt <= MAX_FINISH_ATTEMPTS; attempt++) {
    for (;;) {
      options.signal?.throwIfAborted();
      const batch = await store.reembed.pending(batchSize);
      if (batch.length === 0) break;
      const vectors = await embedder.embed(batch.map((m) => m.text));
      if (vectors.length !== batch.length) {
        throw new MemoryError(
          'embedder_failed',
          `Embedder ${embedder.id} returned ${vectors.length} vectors for ${batch.length} texts.`,
        );
      }
      await store.reembed.fill(
        batch.map(({ kind, id }, i) => ({
          kind,
          id,
          embedding: vectors[i] ?? [],
        })),
      );
      done += batch.length;
      options.onProgress?.({ done });
    }
    if (await store.reembed.finish()) return;
  }
  throw new MemoryError(
    'conflict',
    `Memories kept arriving faster than reembed could finish after ${MAX_FINISH_ATTEMPTS} rounds. Run it again at a quieter time.`,
  );
}
