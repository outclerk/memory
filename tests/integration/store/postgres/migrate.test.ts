import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMORY_PARTITIONS } from '../../../../src/store/postgres/schema.ts';
import { openPostgresStore } from '../../../../src/store/postgres/store.ts';
import {
  createTestDatabase,
  declaredEmbedder,
  type TestDatabase,
} from '../../database.ts';

let db: TestDatabase;

beforeEach(async () => {
  db = await createTestDatabase();
});

afterEach(async () => {
  await db.drop();
});

const open = (
  dims: number,
  extra: { migrate?: 'auto' | 'manual'; id?: string } = {},
) =>
  openPostgresStore({
    databaseUrl: db.url,
    embedder: declaredEmbedder(dims, extra.id),
    ...(extra.migrate ? { migrate: extra.migrate } : {}),
  });

const inspect = async <T>(query: (sql: postgres.Sql) => Promise<T>) => {
  const sql = postgres(db.url, { max: 1 });
  try {
    return await query(sql);
  } finally {
    await sql.end();
  }
};

const embeddingColumn = () =>
  inspect(async (sql) => {
    const [row] = await sql<{ type: string }[]>`
      select format_type(atttypid, atttypmod) as type from pg_attribute
      where attrelid = 'outclerk_memories'::regclass and attname = 'embedding'`;
    const [index] = await sql<{ def: string }[]>`
      select indexdef as def from pg_indexes
      where indexname = 'outclerk_memories_embedding_idx'`;
    return { type: row?.type, index: index?.def };
  });

describe('migrate', () => {
  it.each([
    [1536, 'halfvec(1536)', 'halfvec_cosine_ops'],
    [3072, 'halfvec(3072)', 'halfvec_cosine_ops'],
  ])('stores %i dims as %s with an HNSW index', async (dims, type, opclass) => {
    const store = await open(dims);
    await store.close();
    const column = await embeddingColumn();
    expect(column.type).toBe(type);
    expect(column.index).toContain('USING hnsw');
    expect(column.index).toContain(opclass);
  });

  it('is safe to run from many processes at once, and again later', async () => {
    const stores = await Promise.all([open(8), open(8), open(8)]);
    await Promise.all(stores.map((s) => s.close()));
    await (await open(8)).close();
    expect((await embeddingColumn()).type).toBe('halfvec(8)');
  });

  it('hash-partitions memories by scope, each partition with its own HNSW index', async () => {
    await (await open(8)).close();
    const layout = await inspect(async (sql) => {
      const [parent] = await sql<{ key: string }[]>`
        select pg_get_partkeydef('outclerk_memories'::regclass) as key`;
      const parts = await sql<{ name: string }[]>`
        select c.relname as name from pg_inherits i
        join pg_class c on c.oid = i.inhrelid
        where i.inhparent = 'outclerk_memories'::regclass`;
      const indexed = await sql<{ n: number }[]>`
        select count(*)::int as n from pg_indexes
        where tablename like 'outclerk_memories_p%' and indexdef like '%USING hnsw%'`;
      return { key: parent?.key, parts: parts.length, hnsw: indexed[0]?.n };
    });
    expect(layout.key).toBe('HASH (scope)');
    expect(layout.parts).toBe(MEMORY_PARTITIONS);
    expect(layout.hnsw).toBe(MEMORY_PARTITIONS);
  });

  it('probes the model for its size when the embedder does not declare it', async () => {
    const embed = vi.fn(async (texts: readonly string[]) =>
      texts.map(() => [0.1, 0.2, 0.3]),
    );
    const store = await openPostgresStore({
      databaseUrl: db.url,
      embedder: { id: 'probed', embed },
    });
    await store.close();
    expect(embed).toHaveBeenCalledTimes(1);
    expect((await embeddingColumn()).type).toBe('halfvec(3)');
  });

  it('adds kind and pinned to a 0.1.0 table, keeping its rows as unpinned facts', async () => {
    await (await open(8)).close();
    await inspect(async (sql) => {
      await sql`alter table outclerk_memories drop column kind, drop column pinned`;
      await sql`
        insert into outclerk_memories (id, scope, text, source_by, source_session,
          source_operation_id, valid_from, embedding)
        values ('old', 'team', 'From 0.1.0.', 'direct', 's', 'o', now(),
          array_fill(0.1, array[8])::halfvec(8))`;
    });

    const store = await open(8);
    const old = await store.get('old');
    await store.close();

    expect(old).toMatchObject({ kind: 'fact', pinned: false });
  });

  it('adds a summary vector to a 0.2.0 episodes table; its old runs are kept but never found by meaning', async () => {
    await (await open(8)).close();
    await inspect(async (sql) => {
      await sql`drop index if exists outclerk_memory_episodes_embedding_idx`;
      await sql`alter table outclerk_memory_episodes drop column embedding`;
      await sql`
        insert into outclerk_memory_episodes (id, scope, session, at, summary, shown)
        values ('old-run', 'team', 's', now(), 'From 0.2.0.', '{}')`;
    });

    const store = await open(8);
    const old = await store.episode('old-run');
    const found = await store.searchEpisodes({
      scope: 'team',
      embedding: Array(8).fill(0.1),
      limit: 5,
    });
    await store.close();

    expect(old).toMatchObject({ summary: 'From 0.2.0.' });
    expect(found).toEqual([]);
  });

  it('refuses to start in manual mode before the schema exists', async () => {
    await expect(open(8, { migrate: 'manual' })).rejects.toMatchObject({
      code: 'schema_missing',
    });
  });

  it('starts in manual mode once the schema exists', async () => {
    await (await open(8)).close();
    await (await open(8, { migrate: 'manual' })).close();
  });

  it.each([
    ['another model', { id: 'other-model' }, 8],
    ['another size', {}, 16],
  ])(
    'refuses an embedder with %s than the stored vectors',
    async (_, extra, dims) => {
      await (await open(8)).close();
      await expect(open(dims, extra)).rejects.toMatchObject({
        code: 'embedder_mismatch',
      });
    },
  );
});
