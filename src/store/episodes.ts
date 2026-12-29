import { assertDims, cosineSimilarity } from '../embedding/embedder.ts';
import type { Episode } from '../episode.ts';
import { MemoryError } from '../error.ts';
import { isInScope } from '../memory.ts';
import type {
  EpisodeQuery,
  EpisodeSearch,
  ForgetTarget,
  ScoredEpisode,
  StoredEpisode,
} from './contract.ts';

/**
 * Episode rules for a store that holds them in memory. Pure, so the
 * in-memory store can apply them to whatever state it holds.
 */

/** Episodes, and the vectors of their summaries by episode id. */
export type EpisodeState = {
  readonly episodes: ReadonlyMap<string, Episode>;
  readonly episodeVectors: ReadonlyMap<string, readonly number[]>;
};

export function matchesQuery(
  episode: Episode,
  { scope, session, since, result }: EpisodeQuery,
): boolean {
  return (
    episode.scope === scope &&
    (session === undefined || episode.session === session) &&
    (since === undefined || episode.at >= since) &&
    (result === undefined || episode.outcome?.result === result)
  );
}

/** The episodes closest to the query's vector, best first. */
export function searchEpisodes(
  { episodes, episodeVectors }: EpisodeState,
  { scope, embedding, limit, sessions, exclude = [] }: EpisodeSearch,
): ScoredEpisode[] {
  const left = new Set(exclude);
  return [...episodes.values()]
    .filter(
      (e) =>
        e.scope === scope &&
        !left.has(e.id) &&
        (sessions === undefined || sessions.includes(e.session)),
    )
    .flatMap((episode) => {
      const vector = episodeVectors.get(episode.id);
      return vector
        ? [{ episode, similarity: cosineSimilarity(embedding, vector) }]
        : [];
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

/**
 * One write's episodes, held apart until the write commits, so a write that
 * throws keeps none of them.
 */
export function createEpisodeDraft(
  scope: string,
  current: () => EpisodeState & { readonly dims: number },
) {
  const added = new Map<string, Episode>();
  const vectors = new Map<string, readonly number[]>();
  return {
    writer: {
      async insertEpisode({ embedding, ...episode }: StoredEpisode) {
        if (episode.scope !== scope) {
          throw new MemoryError(
            'invalid_input',
            `Episode ${episode.id} is in scope "${episode.scope}", not "${scope}".`,
          );
        }
        assertDims(embedding, current().dims);
        if (added.has(episode.id) || current().episodes.has(episode.id)) {
          throw new MemoryError(
            'conflict',
            `Episode ${episode.id} already exists.`,
          );
        }
        added.set(episode.id, Object.freeze({ ...episode }));
        vectors.set(episode.id, embedding);
      },
    },
    commit: (state: EpisodeState): EpisodeState => ({
      episodes: new Map([...state.episodes, ...added]),
      episodeVectors: new Map([...state.episodeVectors, ...vectors]),
    }),
  };
}

/** Ids of the episodes a forget removes. A single memory id takes none. */
export function forgottenEpisodes(
  episodes: Iterable<Episode>,
  target: ForgetTarget,
): Set<string> {
  if ('id' in target) return new Set();
  const doomed = [...episodes].filter(
    (e) =>
      isInScope(e, target.scope) &&
      (!('session' in target) || e.session === target.session),
  );
  return new Set(doomed.map((e) => e.id));
}

/** The state without the episodes a forget removes, vectors included. */
export function withoutEpisodes(
  state: EpisodeState,
  gone: ReadonlySet<string>,
): EpisodeState {
  const keep = <V>(map: ReadonlyMap<string, V>) =>
    new Map([...map].filter(([id]) => !gone.has(id)));
  return {
    episodes: keep(state.episodes),
    episodeVectors: keep(state.episodeVectors),
  };
}
