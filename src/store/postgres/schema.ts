import type { VectorType } from './vector-type.ts';

export const SCHEMA_VERSION = 1;

/**
 * Hash partitions of the memories table. A search reads one partition, so
 * each HNSW index holds a fraction of the rows, and a big scope crowds out
 * fewer of a small scope's neighbors. Fixed: changing it means a rebuild.
 */
export const MEMORY_PARTITIONS = 16;

export const TABLES = {
  memories: 'outclerk_memories',
  operations: 'outclerk_memory_operations',
  episodes: 'outclerk_memory_episodes',
  config: 'outclerk_memory_config',
} as const;

export const EMBEDDING_INDEX = `${TABLES.memories}_embedding_idx`;
export const EPISODE_EMBEDDING_INDEX = `${TABLES.episodes}_embedding_idx`;

/** The HNSW index search uses. Rebuilt when a reembed swaps the vectors. */
export const embeddingIndexSql = ({ opclass }: VectorType): string =>
  `create index if not exists ${EMBEDDING_INDEX} on ${TABLES.memories} using hnsw (embedding ${opclass})`;

/** The same for episode summaries. Rows without a vector are left out. */
export const episodeEmbeddingIndexSql = ({ opclass }: VectorType): string =>
  `create index if not exists ${EPISODE_EMBEDDING_INDEX} on ${TABLES.episodes} using hnsw (embedding ${opclass}) where embedding is not null`;

const partitionsSql = (): string =>
  Array.from(
    { length: MEMORY_PARTITIONS },
    (_, i) =>
      `create table if not exists ${TABLES.memories}_p${i} partition of ${TABLES.memories} for values with (modulus ${MEMORY_PARTITIONS}, remainder ${i});`,
  ).join('\n');

/**
 * The tables, for vectors of one type. Safe to run again: every statement
 * creates only what is missing. For apps that run their own migrations.
 */
export function schemaSql(type: VectorType): string {
  const { memories, operations, config, episodes } = TABLES;
  const { column } = type;
  return `
-- In public, so a store in its own schema still finds the vector types.
create extension if not exists vector with schema public;

create table if not exists ${config} (
  singleton boolean primary key default true check (singleton),
  schema_version integer not null,
  embedder_id text not null,
  dims integer not null,
  -- Set while a reembed moves vectors to another embedder.
  next_embedder_id text,
  next_dims integer
);

-- Partitioned on scope, so the key must hold it. The writer refuses an id
-- taken in another scope.
create table if not exists ${memories} (
  -- A sequence rather than an identity: Postgres 16 has no identity
  -- columns on partitioned tables.
  seq bigserial not null,
  id text not null,
  scope text not null,
  text text not null,
  source_by text not null check (source_by in ('extraction', 'direct')),
  source_session text not null,
  source_operation_id text not null,
  source_turn_from integer,
  source_turn_to integer,
  valid_from timestamptz not null,
  invalid_at timestamptz,
  invalidated_by text,
  supersedes text,
  embedding ${column} not null,
  primary key (scope, id)
) partition by hash (scope);
${partitionsSql()}
-- Added after 0.1.0. Columns added here, not in create table, so a 0.1.0
-- database gains them on open: its rows become unpinned facts.
alter table ${memories}
  add column if not exists kind text not null default 'fact'
    check (kind in ('fact', 'lesson')),
  add column if not exists pinned boolean not null default false;
create index if not exists ${memories}_id_idx on ${memories} (id);
create index if not exists ${memories}_scope_idx on ${memories} (scope, seq);
create index if not exists ${memories}_session_idx on ${memories} (source_session);
create index if not exists ${memories}_supersedes_idx on ${memories} (supersedes);
create index if not exists ${memories}_pinned_idx on ${memories} (scope, seq)
  where pinned and invalid_at is null;
${embeddingIndexSql(type)};

create table if not exists ${operations} (
  operation_id text primary key,
  scope text not null,
  seen_at timestamptz not null default now()
);

-- One row per run: the logbook. Written once, never edited.
create table if not exists ${episodes} (
  id text primary key,
  scope text not null,
  session text not null,
  at timestamptz not null,
  summary text not null,
  shown text[] not null,
  result text check (result in ('pass', 'fail')),
  signal text,
  check ((result is null) = (signal is null))
);
create index if not exists ${episodes}_scope_idx on ${episodes} (scope, at);
create index if not exists ${episodes}_session_idx on ${episodes} (session);
-- Added in 0.3.0: the summary's vector, so runs can be found by meaning.
-- Null for episodes written before, which are never found that way.
alter table ${episodes} add column if not exists embedding ${column};
${episodeEmbeddingIndexSql(type)};
`;
}
