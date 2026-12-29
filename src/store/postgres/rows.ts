import type { Sql } from 'postgres';
import type { Memory, MemoryKind } from '../../memory.ts';

/** A row of the memories table, without its vector. */
export type MemoryRow = {
  id: string;
  scope: string;
  text: string;
  kind: MemoryKind;
  pinned: boolean;
  source_by: 'extraction' | 'direct';
  source_session: string;
  source_operation_id: string;
  source_turn_from: number | null;
  source_turn_to: number | null;
  valid_from: Date;
  invalid_at: Date | null;
  invalidated_by: string | null;
  supersedes: string | null;
};

/** Every column but the vector, which never leaves the store. */
export const MEMORY_COLUMNS = [
  'id',
  'scope',
  'text',
  'kind',
  'pinned',
  'source_by',
  'source_session',
  'source_operation_id',
  'source_turn_from',
  'source_turn_to',
  'valid_from',
  'invalid_at',
  'invalidated_by',
  'supersedes',
] as const;

export const memoryColumns = (sql: Sql) => sql(MEMORY_COLUMNS);

export function toMemory(row: MemoryRow): Memory {
  const turns =
    row.source_turn_from !== null && row.source_turn_to !== null
      ? { turns: [row.source_turn_from, row.source_turn_to] as const }
      : {};
  return {
    id: row.id,
    scope: row.scope,
    text: row.text,
    kind: row.kind,
    pinned: row.pinned,
    source: {
      by: row.source_by,
      session: row.source_session,
      operationId: row.source_operation_id,
      ...turns,
    },
    validFrom: row.valid_from,
    ...(row.invalid_at ? { invalidAt: row.invalid_at } : {}),
    ...(row.invalidated_by ? { invalidatedBy: row.invalidated_by } : {}),
    ...(row.supersedes ? { supersedes: row.supersedes } : {}),
  };
}

/** The filter for rows of `scope`, or of every scope when there is none. */
export const scopeWhere = (sql: Sql, scope?: string) =>
  scope === undefined ? sql`true` : sql`scope = ${scope}`;

/** The filter for versions that held at `asOf`, or hold now. */
export const validAt = (sql: Sql, asOf?: Date) =>
  asOf === undefined
    ? sql`invalid_at is null`
    : sql`valid_from <= ${asOf} and (invalid_at is null or invalid_at > ${asOf})`;
