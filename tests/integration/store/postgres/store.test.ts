import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StoredMemory } from '../../../../src/store/contract.ts';
import { openPostgresStore } from '../../../../src/store/postgres/store.ts';
import { describeStoreContract } from '../../../unit/store/contract.suite.ts';
import { describeEpisodeContract } from '../../../unit/store/episodes.suite.ts';
import {
  createTestDatabase,
  declaredEmbedder,
  type TestDatabase,
} from '../../database.ts';

describe.each([1536, 3072])('openPostgresStore at %i dims', (dims) => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db.drop();
  });

  const open = async () => {
    const store = await openPostgresStore({
      databaseUrl: db.url,
      embedder: declaredEmbedder(dims),
    });
    await db.reset();
    return store;
  };
  describeStoreContract('store contract', { dims, open });
  describeEpisodeContract('store contract', { dims, open });
});

describe('filtered search', () => {
  const DIMS = 16;
  const LIMIT = 10;
  /** Enough rows that pgvector's default ef_search of 40 sees only the big scope. */
  const BIG = 3000;
  const SMALL_SCOPES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db.drop();
  });

  /** A vector near the first axis: the smaller the spread, the nearer the query. */
  const nearQuery = (i: number, spread: number): number[] =>
    Array.from({ length: DIMS }, (_, d) =>
      d === 0 ? 1 : Math.sin(i * 7.3 + d) * spread,
    );

  const memory = (scope: string, i: number, spread: number): StoredMemory => ({
    id: `${scope}-${i}`,
    scope,
    text: `memory ${i}`,
    kind: 'fact',
    pinned: false,
    source: { by: 'direct', session: 's', operationId: `op-${scope}-${i}` },
    validFrom: new Date('2026-01-01T00:00:00Z'),
    embedding: nearQuery(i, spread),
  });

  it('fills the limit for small scopes that share an index with a big one', async () => {
    const store = await openPostgresStore({
      databaseUrl: db.url,
      embedder: declaredEmbedder(DIMS),
    });
    try {
      await store.write('big', async (tx) => {
        for (let i = 0; i < BIG; i++) await tx.insert(memory('big', i, 0.1));
      });
      for (const scope of SMALL_SCOPES) {
        await store.write(scope, async (tx) => {
          for (let i = 0; i < LIMIT * 2; i++) {
            await tx.insert(memory(scope, i, 3));
          }
        });
      }
      const query = nearQuery(0, 0);
      for (const scope of SMALL_SCOPES) {
        const hits = await store.search({
          scope,
          embedding: query,
          limit: LIMIT,
        });
        expect(hits, `scope ${scope}`).toHaveLength(LIMIT);
        expect(hits.every((h) => h.memory.scope === scope)).toBe(true);
      }
    } finally {
      await store.close();
    }
  });
});
