import type { Sql, TransactionSql } from 'postgres';
import { MemoryError } from '../../error.ts';
import { MEMORY_COLUMNS } from './rows.ts';
import { SCHEMA_VERSION, schemaSql, TABLES } from './schema.ts';
import type { VectorType } from './vector-type.ts';

const OLD_TABLE = `${TABLES.memories}_v1`;

/** Names the version 1 table held that the new one needs. */
const V1_INDEXES = [
  'scope_idx',
  'session_idx',
  'supersedes_idx',
  'embedding_idx',
].map((name) => `${TABLES.memories}_${name}`);

/** True when the memories table is a version 1 table: plain, not partitioned. */
export async function isV1(sql: Sql | TransactionSql): Promise<boolean> {
  const [row] = await sql<{ kind: string }[]>`
    select relkind as kind from pg_class
    where oid = to_regclass(${TABLES.memories})`;
  return row !== undefined && row.kind !== 'p';
}

/**
 * Moves a version 1 table into the partitioned, half precision one, inside
 * the caller's transaction and migrate lock. Every row keeps its id and seq.
 */
export async function upgradeFromV1(
  tx: TransactionSql,
  type: VectorType,
): Promise<void> {
  if (!(await isV1(tx))) return;
  await assertNoReembed(tx);
  await tx`alter table ${tx(TABLES.memories)} rename to ${tx(OLD_TABLE)}`;
  await tx`alter table ${tx(OLD_TABLE)} drop constraint ${tx(`${TABLES.memories}_pkey`)}`;
  await tx`alter table ${tx(OLD_TABLE)} alter column seq drop identity`;
  for (const index of V1_INDEXES) await tx`drop index if exists ${tx(index)}`;

  await tx.unsafe(schemaSql(type));
  const columns = tx(['seq', ...MEMORY_COLUMNS]);
  await tx`
    insert into ${tx(TABLES.memories)} (${columns}, embedding)
    select ${columns}, embedding::${tx.unsafe(type.column)} from ${tx(OLD_TABLE)}`;
  await tx`
    select setval(pg_get_serial_sequence(${TABLES.memories}, 'seq'),
      coalesce((select max(seq) from ${tx(TABLES.memories)}), 0) + 1, false)`;
  await tx`drop table ${tx(OLD_TABLE)}`;
  await tx`update ${tx(TABLES.config)} set schema_version = ${SCHEMA_VERSION}`;
}

async function assertNoReembed(tx: TransactionSql): Promise<void> {
  const [row] = await tx<{ next: string | null }[]>`
    select next_embedder_id as next from ${tx(TABLES.config)}`;
  if (row?.next) {
    throw new MemoryError(
      'conflict',
      `A reembed to ${row.next} is in progress. Finish it on the old version before upgrading.`,
    );
  }
}
