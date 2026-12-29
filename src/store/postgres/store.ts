import postgres, { type Sql } from 'postgres';
import {
  assertDims,
  type Embedder,
  resolveDims,
} from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import type { ForgetTarget, Store } from '../contract.ts';
import { episodeReads, episodeSearch, forgetEpisodes } from './episodes.ts';
import { efSearchFor } from './hnsw.ts';
import {
  assertSameEmbedder,
  assertSchema,
  claimEmbedder,
  migrate,
} from './migrate.ts';
import { createReembed } from './reembed.ts';
import {
  type MemoryRow,
  memoryColumns,
  scopeWhere,
  toMemory,
  validAt,
} from './rows.ts';
import { TABLES } from './schema.ts';
import {
  toVectorLiteral,
  type VectorType,
  vectorTypeFor,
} from './vector-type.ts';
import { createWriter } from './writer.ts';

export type PostgresStoreOptions = {
  readonly databaseUrl: string;
  /** Fixes the vector size and the model the stored vectors belong to. */
  readonly embedder: Embedder;
  /**
   * `auto` (default): create missing tables on open. `manual`: the app runs
   * `schemaSql` in its own migrations, and open only checks.
   */
  readonly migrate?: 'auto' | 'manual';
  /** Connection pool size. Default 10. */
  readonly maxConnections?: number;
  /**
   * A Postgres schema of its own for the tables, created when missing.
   * Default: `public`. Set it when another tool (Prisma, say) manages
   * `public` and would see these tables as drift.
   */
  readonly schema?: string;
};

const DEFAULT_MAX_CONNECTIONS = 10;
const SCOPE_LOCK_PREFIX = 'outclerk_memory:scope:';
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

function connect(options: PostgresStoreOptions): Sql {
  const { schema } = options;
  if (schema !== undefined && !SCHEMA_NAME.test(schema)) {
    throw new MemoryError(
      'invalid_input',
      `Schema "${schema}" must be lowercase letters, digits and underscores.`,
    );
  }
  return postgres(options.databaseUrl, {
    max: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
    onnotice: () => {},
    // Every unqualified name then means this schema; pgvector stays in public.
    ...(schema ? { connection: { search_path: `${schema}, public` } } : {}),
  });
}

/**
 * Opens a store on Postgres with pgvector: connects, checks pgvector,
 * migrates when allowed, and ties the database to the embedder.
 */
export async function openPostgresStore(
  options: PostgresStoreOptions,
): Promise<Store> {
  const sql = connect(options);
  try {
    const type = vectorTypeFor(await resolveDims(options.embedder));
    await assertSameEmbedder(sql, options.embedder.id, type.dims);
    if (options.migrate === 'manual') await assertSchema(sql);
    else await migrate(sql, type, options.schema);
    await claimEmbedder(sql, options.embedder.id, type.dims);
    return createPostgresStore(sql, type);
  } catch (error) {
    await sql.end();
    throw error;
  }
}

function createPostgresStore(sql: Sql, initialType: VectorType): Store {
  let type = initialType;
  const memories = sql(TABLES.memories);
  const columns = memoryColumns(sql);
  let closed = false;
  const ensureOpen = () => {
    if (closed) throw new MemoryError('closed', 'The memory store is closed.');
  };
  const select = (where: ReturnType<Sql>) =>
    sql<
      MemoryRow[]
    >`select ${columns} from ${memories} where ${where} order by seq`;

  return {
    async write(scope, work) {
      ensureOpen();
      // A transaction lock: Postgres releases it on commit or rollback, and
      // it holds across every process that shares the database.
      const result = await sql.begin(async (tx) => {
        // Keyed by schema too: two schemas are two stores.
        await tx`select pg_advisory_xact_lock(hashtextextended(${SCOPE_LOCK_PREFIX} || current_schema() || ':' || ${scope}, 0))`;
        return work(createWriter(tx, scope, type));
      });
      return result as Awaited<ReturnType<typeof work>>;
    },
    async search({ scope, embedding, limit, asOf }) {
      ensureOpen();
      assertDims(embedding, type.dims);
      const query = sql`${toVectorLiteral(embedding)}::${sql.unsafe(type.column)}`;
      const valid = validAt(sql, asOf);
      const rows = await sql.begin(async (tx) => {
        // Keep walking the index until enough rows pass the scope filter.
        await tx`set local hnsw.iterative_scan = strict_order`;
        await tx`select set_config('hnsw.ef_search', ${String(efSearchFor(limit))}, true)`;
        return tx<(MemoryRow & { distance: number })[]>`
          select ${columns}, embedding <=> ${query} as distance
          from ${memories}
          where scope = ${scope} and ${valid}
          order by embedding <=> ${query}
          limit ${limit}`;
      });
      return rows.map(({ distance, ...row }) => ({
        memory: toMemory(row),
        similarity: 1 - distance,
      }));
    },
    async valid(scope, asOf) {
      ensureOpen();
      const rows = await select(
        sql`scope = ${scope} and ${validAt(sql, asOf)}`,
      );
      return rows.map(toMemory);
    },
    async pinned(scope) {
      ensureOpen();
      const rows = await select(
        sql`scope = ${scope} and pinned and invalid_at is null`,
      );
      return rows.map(toMemory);
    },
    async get(id) {
      ensureOpen();
      const [row] = await select(sql`id = ${id}`);
      return row && toMemory(row);
    },
    async versions(id) {
      ensureOpen();
      const rows = await select(sql`id in (${versionIds(sql, id)})`);
      return rows.map(toMemory);
    },
    ...episodeReads(sql),
    ...episodeSearch(sql, () => type),
    async forget(target) {
      ensureOpen();
      // Two statements, not one transaction: a forget run again finishes it.
      await forgetEpisodes(sql, target);
      const result = await sql`
        delete from ${memories} where ${forgetWhere(sql, target)}`;
      return result.count;
    },
    reembed: createReembed(sql, (next) => {
      type = next;
    }),
    async close() {
      if (closed) return;
      closed = true;
      await sql.end();
    },
  };
}

/**
 * Ids of every version linked to `id` through `supersedes`, both ways.
 * `union` rather than `union all`, so a loop in the links still ends.
 */
function versionIds(sql: Sql, id: string) {
  const memories = sql(TABLES.memories);
  return sql`
    with recursive
      back(id, supersedes) as (
        select id, supersedes from ${memories} where id = ${id}
        union
        select m.id, m.supersedes from ${memories} m join back b on m.id = b.supersedes
      ),
      fwd(id) as (
        select id from ${memories} where id = ${id}
        union
        select m.id from ${memories} m join fwd f on m.supersedes = f.id
      )
    select id from back union select id from fwd`;
}

function forgetWhere(sql: Sql, target: ForgetTarget) {
  const scoped = scopeWhere(sql, target.scope);
  if ('id' in target) {
    return sql`id in (${versionIds(sql, target.id)}) and ${scoped}`;
  }
  if ('session' in target) {
    return sql`source_session = ${target.session} and ${scoped}`;
  }
  return scoped;
}
