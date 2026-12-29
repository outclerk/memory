import type { Sql, TransactionSql } from 'postgres';
import { assertDims } from '../../embedding/embedder.ts';
import type { Episode } from '../../episode.ts';
import { MemoryError } from '../../error.ts';
import type {
  EpisodeQuery,
  EpisodeSearch,
  ForgetTarget,
  ScoredEpisode,
  StoredEpisode,
} from '../contract.ts';
import { efSearchFor } from './hnsw.ts';
import { scopeWhere } from './rows.ts';
import { TABLES } from './schema.ts';
import { toVectorLiteral, type VectorType } from './vector-type.ts';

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

export function episodeWrites(
  tx: TransactionSql,
  scope: string,
  type: VectorType,
) {
  return {
    async insertEpisode({ embedding, ...episode }: StoredEpisode) {
      if (episode.scope !== scope) {
        throw new MemoryError(
          'invalid_input',
          `Episode ${episode.id} is in scope "${episode.scope}", not "${scope}".`,
        );
      }
      assertDims(embedding, type.dims);
      const vector = tx`${toVectorLiteral(embedding)}::${tx.unsafe(type.column)}`;
      const inserted = await tx`
        insert into ${tx(TABLES.episodes)}
          (id, scope, session, at, summary, shown, result, signal, embedding)
        values (${episode.id}, ${scope}, ${episode.session}, ${episode.at},
          ${episode.summary}, ${episode.shown as string[]},
          ${episode.outcome?.result ?? null}, ${episode.outcome?.signal ?? null},
          ${vector})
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

/**
 * Episodes closest to a vector, by their summaries' HNSW index. `type` is
 * read on every search: a reembed can swap it while the store is open.
 */
export function episodeSearch(sql: Sql, type: () => VectorType) {
  return {
    async searchEpisodes({
      scope,
      embedding,
      limit,
      sessions,
      exclude = [],
    }: EpisodeSearch): Promise<ScoredEpisode[]> {
      const { dims, column } = type();
      assertDims(embedding, dims);
      if (sessions?.length === 0) return [];
      const query = sql`${toVectorLiteral(embedding)}::${sql.unsafe(column)}`;
      const rows = await sql.begin(async (tx) => {
        // Keep walking the index until enough rows pass the filters.
        await tx`set local hnsw.iterative_scan = strict_order`;
        await tx`select set_config('hnsw.ef_search', ${String(efSearchFor(limit))}, true)`;
        return tx<(EpisodeRow & { distance: number })[]>`
          select id, scope, session, at, summary, shown, result, signal,
            embedding <=> ${query} as distance
          from ${tx(TABLES.episodes)}
          where scope = ${scope} and embedding is not null
            ${sessions ? tx`and session = any(${sessions as string[]})` : tx``}
            and not (id = any(${exclude as string[]}))
          order by embedding <=> ${query}
          limit ${limit}`;
      });
      return rows.map(({ distance, ...row }) => ({
        episode: toEpisode(row),
        similarity: 1 - distance,
      }));
    },
  };
}

/** Deletes the episodes a forget takes. A single memory id takes none. */
export async function forgetEpisodes(sql: Sql, target: ForgetTarget) {
  if ('id' in target) return;
  const scoped = scopeWhere(sql, target.scope);
  const where =
    'session' in target
      ? sql`session = ${target.session} and ${scoped}`
      : scoped;
  await sql`delete from ${sql(TABLES.episodes)} where ${where}`;
}
