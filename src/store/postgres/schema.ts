import type { VectorType } from './vector-type.ts';

export const SCHEMA_VERSION = 1;

export const TABLES = {
  memories: 'outclerk_memories',
  operations: 'outclerk_memory_operations',
  config: 'outclerk_memory_config',
} as const;

/**
 * The tables, for vectors of one type. Safe to run again: every statement
 * creates only what is missing. For apps that run their own migrations.
 */
export function schemaSql({ column, opclass }: VectorType): string {
  const { memories, operations, config } = TABLES;
  return `
create extension if not exists vector;

create table if not exists ${config} (
  singleton boolean primary key default true check (singleton),
  schema_version integer not null,
  embedder_id text not null,
  dims integer not null
);

create table if not exists ${memories} (
  seq bigint generated always as identity,
  id text primary key,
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
  embedding ${column} not null
);

create index if not exists ${memories}_scope_idx on ${memories} (scope, seq);
create index if not exists ${memories}_session_idx on ${memories} (source_session);
create index if not exists ${memories}_supersedes_idx on ${memories} (supersedes);
create index if not exists ${memories}_embedding_idx
  on ${memories} using hnsw (embedding ${opclass});

create table if not exists ${operations} (
  operation_id text primary key,
  scope text not null,
  seen_at timestamptz not null default now()
);
`;
}
