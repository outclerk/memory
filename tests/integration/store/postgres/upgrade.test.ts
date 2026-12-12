import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openPostgresStore } from '../../../../src/store/postgres/store.ts';
import {
  createTestDatabase,
  declaredEmbedder,
  type TestDatabase,
} from '../../database.ts';

const DIMS = 8;

/** Schema version 1: one plain table and full-precision vectors. */
const V1_SCHEMA = `
create extension if not exists vector;
create table outclerk_memory_config (
  singleton boolean primary key default true check (singleton),
  schema_version integer not null, embedder_id text not null, dims integer not null,
  next_embedder_id text, next_dims integer);
create table outclerk_memories (
  seq bigint generated always as identity, id text primary key, scope text not null,
  text text not null, source_by text not null, source_session text not null,
  source_operation_id text not null, source_turn_from integer, source_turn_to integer,
  valid_from timestamptz not null, invalid_at timestamptz, invalidated_by text,
  supersedes text, embedding vector(${DIMS}) not null);
create index outclerk_memories_scope_idx on outclerk_memories (scope, seq);
create index outclerk_memories_session_idx on outclerk_memories (source_session);
create index outclerk_memories_supersedes_idx on outclerk_memories (supersedes);
create index outclerk_memories_embedding_idx on outclerk_memories using hnsw (embedding vector_cosine_ops);
create table outclerk_memory_operations (
  operation_id text primary key, scope text not null, seen_at timestamptz not null default now());
insert into outclerk_memory_config (schema_version, embedder_id, dims)
  values (1, 'test-${DIMS}', ${DIMS});
`;

const vec = (...values: number[]) =>
  `[${Array.from({ length: DIMS }, (_, i) => values[i] ?? 0).join(',')}]`;

let db: TestDatabase;
let sql: postgres.Sql;

beforeEach(async () => {
  db = await createTestDatabase();
  sql = postgres(db.url, { max: 1, onnotice: () => {} });
  await sql.unsafe(V1_SCHEMA);
  for (const [id, scope, v] of [
    ['a', 'team', vec(1)],
    ['b', 'team', vec(0, 1)],
    ['c', 'solo', vec(1, 1)],
  ] as const) {
    await sql`
      insert into outclerk_memories (id, scope, text, source_by, source_session,
        source_operation_id, valid_from, embedding)
      values (${id}, ${scope}, ${`memory ${id}`}, 'direct', 's', ${`op-${id}`},
        now(), ${v}::vector)`;
  }
});

afterEach(async () => {
  await sql.end();
  await db.drop();
});

const open = (migrate?: 'manual') =>
  openPostgresStore({
    databaseUrl: db.url,
    embedder: declaredEmbedder(DIMS),
    ...(migrate ? { migrate } : {}),
  });

describe('upgrade from schema version 1', () => {
  it('moves every memory into the partitioned halfvec table', async () => {
    const store = await open();
    const hits = await store.search({
      scope: 'team',
      embedding: [1, 0, 0, 0, 0, 0, 0, 0],
      limit: 5,
    });
    await store.close();

    expect(hits.map((h) => h.memory.id)).toEqual(['a', 'b']);
    const [table] = await sql<{ kind: string; version: number }[]>`
      select c.relkind as kind, (select schema_version from outclerk_memory_config) as version
      from pg_class c where c.relname = 'outclerk_memories'`;
    expect(table).toEqual({ kind: 'p', version: 2 });
    const [old] = await sql<{ found: string | null }[]>`
      select to_regclass('outclerk_memories_v1') as found`;
    expect(old?.found).toBeNull();
  });

  it('keeps writing after the move, without reusing an old seq', async () => {
    const store = await open();
    await store.write('team', (tx) =>
      tx.insert({
        id: 'd',
        scope: 'team',
        text: 'memory d',
        source: { by: 'direct', session: 's', operationId: 'op-d' },
        validFrom: new Date(),
        embedding: [0, 0, 1, 0, 0, 0, 0, 0],
      }),
    );
    await store.close();
    const rows = await sql<{ id: string }[]>`
      select id from outclerk_memories order by seq`;
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('refuses to start in manual mode until the app upgrades', async () => {
    await expect(open('manual')).rejects.toMatchObject({
      code: 'schema_missing',
    });
  });
});
