import type { Sql } from 'postgres';
import { assertDims } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import type { ReembedTarget, StoreReembed } from '../contract.ts';
import { EMBEDDING_INDEX, embeddingIndexSql, TABLES } from './schema.ts';
import {
  toVectorLiteral,
  type VectorType,
  vectorTypeFor,
} from './vector-type.ts';

const NEXT_COLUMN = 'embedding_next';
const MOVE_LOCK = 'outclerk_memory:migrate';

type Config = {
  embedder_id: string;
  dims: number;
  next_embedder_id: string | null;
  next_dims: number | null;
};

/**
 * Reembed on Postgres: new vectors go in a second column while search keeps
 * the first. `finish` swaps the columns and rebuilds the index under a table
 * lock, so writes wait for the swap and none is lost. Other processes keep
 * their old embedder until restarted.
 */
export function createReembed(
  sql: Sql,
  onSwitch: (type: VectorType) => void,
): StoreReembed {
  const memories = sql(TABLES.memories);
  const config = sql(TABLES.config);
  const next = sql(NEXT_COLUMN);

  const readConfig = async (): Promise<Config> => {
    const [row] = await sql<Config[]>`select * from ${config}`;
    if (!row) throw new MemoryError('schema_missing', 'No embedder recorded.');
    return row;
  };
  const currentTarget = async (): Promise<ReembedTarget> => {
    const row = await readConfig();
    if (!row.next_embedder_id || !row.next_dims) {
      throw new MemoryError('conflict', 'No reembed in progress.');
    }
    return { embedderId: row.next_embedder_id, dims: row.next_dims };
  };

  return {
    async begin(target) {
      const type = vectorTypeFor(target.dims);
      await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${MOVE_LOCK}, 0))`;
        const [row] = await tx<Config[]>`select * from ${config} for update`;
        if (row?.next_embedder_id) {
          if (
            row.next_embedder_id === target.embedderId &&
            row.next_dims === target.dims
          )
            return;
          throw new MemoryError(
            'conflict',
            `A reembed to ${row.next_embedder_id} is already in progress.`,
          );
        }
        await tx`alter table ${memories} add column if not exists ${next} ${tx.unsafe(type.column)}`;
        await tx`update ${config} set next_embedder_id = ${target.embedderId}, next_dims = ${target.dims}`;
      });
    },
    async pending(limit) {
      await currentTarget();
      return sql<{ id: string; text: string }[]>`
        select id, text from ${memories} where ${next} is null order by seq limit ${limit}`;
    },
    async fill(vectors) {
      const target = await currentTarget();
      if (vectors.length === 0) return;
      for (const { embedding } of vectors) assertDims(embedding, target.dims);
      const type = vectorTypeFor(target.dims);
      const ids = vectors.map((v) => v.id);
      const literals = vectors.map((v) => toVectorLiteral(v.embedding));
      await sql`
        update ${memories} m set ${next} = d.e::${sql.unsafe(type.column)}
        from unnest(${ids}::text[], ${literals}::text[]) as d(id, e)
        where m.id = d.id`;
    },
    async finish() {
      const target = await currentTarget();
      const type = vectorTypeFor(target.dims);
      const done = await sql.begin(async (tx) => {
        await tx`lock table ${memories} in share row exclusive mode`;
        const [left] = await tx<{ n: number }[]>`
          select count(*)::int as n from ${memories} where ${next} is null`;
        if ((left?.n ?? 0) > 0) return false;
        await tx`drop index if exists ${tx(EMBEDDING_INDEX)}`;
        await tx`alter table ${memories} drop column embedding`;
        await tx`alter table ${memories} rename column ${next} to embedding`;
        await tx`alter table ${memories} alter column embedding set not null`;
        await tx.unsafe(embeddingIndexSql(type));
        await tx`
          update ${config} set embedder_id = next_embedder_id, dims = next_dims,
            next_embedder_id = null, next_dims = null`;
        return true;
      });
      if (done) onSwitch(type);
      return done;
    },
  };
}
