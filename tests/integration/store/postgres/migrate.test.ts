import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    [1536, 'vector(1536)', 'vector_cosine_ops'],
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
    expect((await embeddingColumn()).type).toBe('vector(8)');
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
    expect((await embeddingColumn()).type).toBe('vector(3)');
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
