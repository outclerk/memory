import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { inject } from 'vitest';
import type { Embedder } from '../../src/embedding/embedder.ts';

export type TestDatabase = {
  readonly url: string;
  /** Empties every table the store made, keeping the schema. */
  reset(): Promise<void>;
  drop(): Promise<void>;
};

/** A database of its own, so test files never see each other's rows. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const adminUrl = inject('adminDatabaseUrl');
  const name = `outclerk_test_${randomUUID().replaceAll('-', '')}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin`create database ${admin(name)}`;
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });

  return {
    url: url.toString(),
    async reset() {
      const tables = await sql<{ name: string }[]>`
        select tablename as name from pg_tables
        where schemaname = 'public' and tablename like 'outclerk_%'
          and tablename <> 'outclerk_memory_config'`;
      if (tables.length === 0) return;
      await sql`truncate ${sql(tables.map((t) => t.name))}`;
    },
    async drop() {
      await sql.end();
      await admin`drop database ${admin(name)} with (force)`;
      await admin.end();
    },
  };
}

/** An embedder that declares its size and is never asked to embed. */
export const declaredEmbedder = (
  dims: number,
  id = `test-${dims}`,
): Embedder => ({
  id,
  dims,
  embed: async () => {
    throw new Error('declaredEmbedder does not embed');
  },
});
