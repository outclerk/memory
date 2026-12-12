import type { Sql, TransactionSql } from 'postgres';
import type { Episode } from '../../episode.ts';
import { MemoryError } from '../../error.ts';
import type { EpisodeQuery, ForgetTarget } from '../contract.ts';
import { TABLES } from './schema.ts';

/** Episodes in Postgres: the write, then the reads. */

type EpisodeRow = {
  id: string;
  scope: string;
  session: string;
  at: Date;
  summary: string;
  shown: string[];
  result: 'pass' | 'fail' | null;
  signal: string | null;
};

function toEpisode({ result, signal, ...rest }: EpisodeRow): Episode {
  return result !== null && signal !== null
    ? { ...rest, outcome: { result, signal } }
    : rest;
}

export function episodeWrites(tx: TransactionSql, scope: string) {
  return {
    async insertEpisode(episode: Episode) {
      if (episode.scope !== scope) {
        throw new MemoryError(
          'invalid_input',
          `Episode ${episode.id} is in scope "${episode.scope}", not "${scope}".`,
        );
      }
      const inserted = await tx`
        insert into ${tx(TABLES.episodes)}
          (id, scope, session, at, summary, shown, result, signal)
        values (${episode.id}, ${scope}, ${episode.session}, ${episode.at},
          ${episode.summary}, ${episode.shown as string[]},
          ${episode.outcome?.result ?? null}, ${episode.outcome?.signal ?? null})
        on conflict (id) do nothing
        returning id`;
      if (inserted.length === 0) {
        throw new MemoryError(
          'conflict',
          `Episode ${episode.id} already exists.`,
        );
      }
    },
  };
}

export function episodeReads(sql: Sql) {
  /** Oldest first; with `last`, only the newest that many. */
  const select = async (where: ReturnType<Sql>, last?: number) => {
    const rows = await sql<EpisodeRow[]>`
      select * from (
        select id, scope, session, at, summary, shown, result, signal
        from ${sql(TABLES.episodes)} where ${where}
        order by at desc, id desc
        ${last === undefined ? sql`` : sql`limit ${last}`}
      ) newest order by at, id`;
    return rows.map(toEpisode);
  };
  return {
    async episode(id: string) {
      const [found] = await select(sql`id = ${id}`);
      return found;
    },
    episodes({ scope, session, since, result, last }: EpisodeQuery) {
      return select(
        sql`scope = ${scope}
          ${session === undefined ? sql`` : sql`and session = ${session}`}
          ${since === undefined ? sql`` : sql`and at >= ${since}`}
          ${result === undefined ? sql`` : sql`and result = ${result}`}`,
        last,
      );
    },
  };
}

/** Deletes the episodes a forget takes. A single memory id takes none. */
export async function forgetEpisodes(sql: Sql, target: ForgetTarget) {
  if ('id' in target) return;
  const where =
    'session' in target
      ? sql`session = ${target.session}`
      : sql`scope = ${target.scope}`;
  await sql`delete from ${sql(TABLES.episodes)} where ${where}`;
}
