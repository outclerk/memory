import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reembed } from '../../../../src/admin/reembed.ts';
import type { Embedder } from '../../../../src/embedding/embedder.ts';
import type { Store, StoredMemory } from '../../../../src/store/contract.ts';
import { openPostgresStore } from '../../../../src/store/postgres/store.ts';
import {
  createTestDatabase,
  declaredEmbedder,
  type TestDatabase,
} from '../../database.ts';

const OLD_DIMS = 4;
/** Above 2,000: the swap also moves the column from vector to halfvec. */
const NEW_DIMS = 2001;

const unit = (dims: number) =>
  Array.from({ length: dims }, (_, i) => (i === 0 ? 1 : 0));

const newEmbedder: Embedder = {
  id: 'new-model',
  dims: NEW_DIMS,
  embed: async (texts) => texts.map(() => unit(NEW_DIMS)),
};

const stored = (id: string): StoredMemory => ({
  id,
  scope: 'engineer',
  text: `memory ${id}`,
  kind: 'fact',
  pinned: false,
  source: { by: 'direct', session: 's', operationId: `op-${id}` },
  validFrom: new Date('2026-01-01'),
  embedding: unit(OLD_DIMS),
});

let db: TestDatabase;
let store: Store;

beforeEach(async () => {
  db = await createTestDatabase();
  store = await openPostgresStore({
    databaseUrl: db.url,
    embedder: declaredEmbedder(OLD_DIMS, 'old-model'),
  });
  for (const id of ['m1', 'm2', 'm3']) {
    await store.write('engineer', (tx) => tx.insert(stored(id)));
  }
});

afterEach(async () => {
  await store.close();
  await db.drop();
});

const search = (embedding: number[]) =>
  store.search({ scope: 'engineer', embedding, limit: 10 });

const columnType = async () => {
  const sql = postgres(db.url, { max: 1 });
  try {
    const [row] = await sql<{ type: string }[]>`
      select format_type(atttypid, atttypmod) as type from pg_attribute
      where attrelid = 'outclerk_memories'::regclass and attname = 'embedding'`;
    return row?.type;
  } finally {
    await sql.end();
  }
};

describe('reembed on Postgres', () => {
  it('keeps search working through the move, then switches column and index', async () => {
    const during: number[] = [];

    await reembed(store, {
      embedder: newEmbedder,
      batchSize: 1,
      onProgress: async () => {
        during.push((await search(unit(OLD_DIMS))).length);
      },
    });

    expect(during.every((count) => count === 3)).toBe(true);
    expect(await columnType()).toBe(`halfvec(${NEW_DIMS})`);
    expect(await search(unit(NEW_DIMS))).toHaveLength(3);
  });

  it('moves episode summaries too, and leaves a run stored without a vector alone', async () => {
    await store.write('engineer', (tx) =>
      tx.insertEpisode({
        id: 'run-1',
        scope: 'engineer',
        session: 's',
        at: new Date('2026-01-01'),
        summary: 'Fixed the build.',
        shown: [],
        embedding: unit(OLD_DIMS),
      }),
    );
    const sql = postgres(db.url, { max: 1 });
    await sql`
      insert into outclerk_memory_episodes (id, scope, session, at, summary, shown)
      values ('run-0', 'engineer', 's', now(), 'From 0.2.0.', '{}')`;
    await sql.end();

    await reembed(store, { embedder: newEmbedder, batchSize: 2 });

    const hits = await store.searchEpisodes({
      scope: 'engineer',
      embedding: unit(NEW_DIMS),
      limit: 5,
    });
    expect(hits.map((h) => h.episode.id)).toEqual(['run-1']);
    expect(await store.episode('run-0')).toBeDefined();
  });

  it('re-embeds memories written during the move before switching', async () => {
    let written = false;

    await reembed(store, {
      embedder: newEmbedder,
      batchSize: 1,
      onProgress: async () => {
        if (written) return;
        written = true;
        await store.write('engineer', (tx) => tx.insert(stored('late')));
      },
    });

    const hits = await search(unit(NEW_DIMS));
    expect(hits.map((h) => h.memory.id).sort()).toEqual([
      'late',
      'm1',
      'm2',
      'm3',
    ]);
  });

  it('lets a new process open with the new embedder, and refuses the old one', async () => {
    await reembed(store, { embedder: newEmbedder });

    const reopened = await openPostgresStore({
      databaseUrl: db.url,
      embedder: newEmbedder,
    });
    await reopened.close();
    await expect(
      openPostgresStore({
        databaseUrl: db.url,
        embedder: declaredEmbedder(OLD_DIMS, 'old-model'),
      }),
    ).rejects.toMatchObject({ code: 'embedder_mismatch' });
  });
});
