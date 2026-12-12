import type { Sql } from 'postgres';
import { MemoryError } from '../../error.ts';
import { SCHEMA_VERSION, schemaSql, TABLES } from './schema.ts';
import { isV1, upgradeFromV1 } from './upgrade.ts';
import type { VectorType } from './vector-type.ts';

/** Oldest pgvector with `hnsw.iterative_scan`, which filtered search needs. */
const MIN_PGVECTOR = [0, 8] as const;
const MIGRATE_LOCK = 'outclerk_memory:migrate';
const INSTALL_HINT =
  'Use a Postgres with pgvector, such as the pgvector/pgvector image, or see https://github.com/pgvector/pgvector#installation.';

/**
 * Creates whatever is missing. Many processes may start at once, so they
 * take turns on one advisory lock.
 */
export async function migrate(
  sql: Sql,
  type: VectorType,
  schema?: string,
): Promise<void> {
  await assertPgvectorAvailable(sql);
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${MIGRATE_LOCK}, 0))`;
    if (schema) await tx`create schema if not exists ${tx(schema)}`;
    await upgradeFromV1(tx, type);
    await tx.unsafe(schemaSql(type));
  });
  await assertPgvectorVersion(sql);
}

/** For `migrate: 'manual'`: the app ran `schemaSql` itself. Check it did. */
export async function assertSchema(sql: Sql): Promise<void> {
  const [row] = await sql<{ found: string | null }[]>`
    select to_regclass(${TABLES.memories}) as found`;
  if (!row?.found) {
    throw new MemoryError(
      'schema_missing',
      `Table ${TABLES.memories} does not exist. Run schemaSql() in your migrations, or open with migrate: 'auto'.`,
    );
  }
  if (await isV1(sql)) {
    throw new MemoryError(
      'schema_missing',
      `Table ${TABLES.memories} is schema version 1. Open once with migrate: 'auto' to upgrade it to version ${SCHEMA_VERSION}.`,
    );
  }
  await assertPgvectorVersion(sql);
}

/**
 * Ties the database to one embedder. Vectors from two models cannot be
 * compared, so a different model or size is refused until a reembed.
 */
export async function claimEmbedder(
  sql: Sql,
  embedderId: string,
  dims: number,
): Promise<void> {
  const config = sql(TABLES.config);
  const claimed = await sql`
    insert into ${config} (schema_version, embedder_id, dims)
    values (${SCHEMA_VERSION}, ${embedderId}, ${dims})
    on conflict (singleton) do nothing
    returning embedder_id`;
  if (claimed.length > 0) return;
  await assertSameEmbedder(sql, embedderId, dims);
}

/**
 * Refuses an embedder other than the one the stored vectors came from. Runs
 * before migrating too: the tables a migration would build for another size
 * clash with the ones already there, and fail with a less useful error.
 */
export async function assertSameEmbedder(
  sql: Sql,
  embedderId: string,
  dims: number,
): Promise<void> {
  const [exists] = await sql<{ found: string | null }[]>`
    select to_regclass(${TABLES.config}) as found`;
  if (!exists?.found) return;
  const [held] = await sql<{ embedder_id: string; dims: number }[]>`
    select embedder_id, dims from ${sql(TABLES.config)}`;
  if (held && (held.embedder_id !== embedderId || held.dims !== dims)) {
    throw new MemoryError(
      'embedder_mismatch',
      `This database holds vectors from ${held.embedder_id} (${held.dims} dims), not ${embedderId} (${dims} dims). Use the same embedder, or reembed.`,
    );
  }
}

async function assertPgvectorAvailable(sql: Sql): Promise<void> {
  const rows = await sql`
    select 1 from pg_available_extensions where name = 'vector'`;
  if (rows.length === 0) {
    throw new MemoryError(
      'pgvector_missing',
      `This Postgres does not have pgvector. ${INSTALL_HINT}`,
    );
  }
}

async function assertPgvectorVersion(sql: Sql): Promise<void> {
  const [row] = await sql<{ version: string }[]>`
    select extversion as version from pg_extension where extname = 'vector'`;
  if (!row) {
    throw new MemoryError(
      'pgvector_missing',
      `pgvector is not enabled in this database. Run: create extension vector. ${INSTALL_HINT}`,
    );
  }
  const [major = 0, minor = 0] = row.version.split('.').map(Number);
  const [needMajor, needMinor] = MIN_PGVECTOR;
  if (major < needMajor || (major === needMajor && minor < needMinor)) {
    throw new MemoryError(
      'pgvector_missing',
      `pgvector ${row.version} is too old; ${needMajor}.${needMinor} or newer is needed. Run: alter extension vector update.`,
    );
  }
}
