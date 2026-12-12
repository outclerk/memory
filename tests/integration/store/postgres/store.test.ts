import { afterAll, beforeAll, describe } from 'vitest';
import { openPostgresStore } from '../../../../src/store/postgres/store.ts';
import { describeStoreContract } from '../../../unit/store/contract.suite.ts';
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

  describeStoreContract('store contract', {
    dims,
    open: async () => {
      const store = await openPostgresStore({
        databaseUrl: db.url,
        embedder: declaredEmbedder(dims),
      });
      await db.reset();
      return store;
    },
  });
});
