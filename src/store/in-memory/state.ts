import type { ReembedKind, ReembedTarget, StoredMemory } from '../contract.ts';
import type { EpisodeState } from '../episodes.ts';

/** A reembed in progress: new vectors by `kind:id`, until the swap. */
export type Move = {
  readonly target: ReembedTarget;
  readonly vectors: ReadonlyMap<string, readonly number[]>;
};

/** Everything the in-memory store holds, replaced whole on every change. */
export type State = EpisodeState & {
  readonly dims: number;
  readonly memories: ReadonlyMap<string, StoredMemory>;
  readonly operations: ReadonlySet<string>;
  readonly move?: Move;
};

export const moveKey = (kind: ReembedKind, id: string): string =>
  `${kind}:${id}`;
