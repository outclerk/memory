import type { Episode } from '../episode.ts';
import { MemoryError } from '../error.ts';
import type { EpisodeQuery, ForgetTarget } from './contract.ts';

/**
 * Episode rules for a store that holds them in memory. Pure, so the
 * in-memory store can apply them to whatever state it holds.
 */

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

/**
 * One write's episodes, held apart until the write commits, so a write that
 * throws keeps none of them.
 */
export function createEpisodeDraft(
  scope: string,
  current: () => ReadonlyMap<string, Episode>,
) {
  const added = new Map<string, Episode>();
  return {
    writer: {
      async insertEpisode(episode: Episode) {
        if (episode.scope !== scope) {
          throw new MemoryError(
            'invalid_input',
            `Episode ${episode.id} is in scope "${episode.scope}", not "${scope}".`,
          );
        }
        if (added.has(episode.id) || current().has(episode.id)) {
          throw new MemoryError(
            'conflict',
            `Episode ${episode.id} already exists.`,
          );
        }
        added.set(episode.id, Object.freeze({ ...episode }));
      },
    },
    commit: (episodes: ReadonlyMap<string, Episode>) =>
      new Map([...episodes, ...added]),
  };
}

/** Ids of the episodes a forget removes. A single memory id takes none. */
export function forgottenEpisodes(
  episodes: Iterable<Episode>,
  target: ForgetTarget,
): Set<string> {
  if ('id' in target) return new Set();
  const doomed = [...episodes].filter((e) =>
    'session' in target
      ? e.session === target.session
      : e.scope === target.scope,
  );
  return new Set(doomed.map((e) => e.id));
}
