import type { TransactionSql } from 'postgres';
import { assertDims } from '../../embedding/embedder.ts';
import { MemoryError } from '../../error.ts';
import type { StoredMemory, StoreWriter } from '../contract.ts';
import { episodeWrites } from './episodes.ts';
import { TABLES } from './schema.ts';
import { toVectorLiteral, type VectorType } from './vector-type.ts';

/**
 * The writes of one `Store.write`, inside its transaction. Each checks
 * before it writes, so a refused write never aborts the transaction.
 */
export function createWriter(
  tx: TransactionSql,
  scope: string,
  type: VectorType,
): StoreWriter {
  const memories = tx(TABLES.memories);
  const operations = tx(TABLES.operations);

  return {
    ...episodeWrites(tx, scope, type),
    async seen(operationId) {
      const rows = await tx`
        select 1 from ${operations} where operation_id = ${operationId}`;
      return rows.length > 0;
    },
    async markSeen(operationId) {
      await tx`
        insert into ${operations} (operation_id, scope)
        values (${operationId}, ${scope})
        on conflict (operation_id) do nothing`;
    },
    async insert(memory) {
      assertInScope(memory, scope);
      assertDims(memory.embedding, type.dims);
      // The key is (scope, id), so an id taken in another scope is checked here.
      const taken = await tx`select 1 from ${memories} where id = ${memory.id}`;
      const inserted =
        taken.length > 0
          ? []
          : await tx`
              insert into ${memories} ${tx(toRow(memory))}
              on conflict (scope, id) do nothing
              returning id`;
      if (inserted.length === 0) {
        throw new MemoryError(
          'conflict',
          `Memory ${memory.id} already exists.`,
        );
      }
    },
    async invalidate({ id, at, by }) {
      const updated = await tx`
        update ${memories} set invalid_at = ${at}, invalidated_by = ${by}
        where id = ${id} and scope = ${scope} and invalid_at is null
        returning id`;
      if (updated.length > 0) return;
      const existing = await tx`
        select 1 from ${memories} where id = ${id} and scope = ${scope}`;
      throw existing.length > 0
        ? new MemoryError('conflict', `Memory ${id} is already invalid.`)
        : new MemoryError('not_found', `No memory ${id} in scope "${scope}".`);
    },
  };
}

function assertInScope(memory: StoredMemory, scope: string): void {
  if (memory.scope !== scope) {
    throw new MemoryError(
      'invalid_input',
      `Memory ${memory.id} is in scope "${memory.scope}", not "${scope}".`,
    );
  }
}

function toRow(memory: StoredMemory) {
  const [from, to] = memory.source.turns ?? [null, null];
  return {
    id: memory.id,
    scope: memory.scope,
    text: memory.text,
    kind: memory.kind,
    pinned: memory.pinned,
    source_by: memory.source.by,
    source_session: memory.source.session,
    source_operation_id: memory.source.operationId,
    source_turn_from: from,
    source_turn_to: to,
    valid_from: memory.validFrom,
    invalid_at: memory.invalidAt ?? null,
    invalidated_by: memory.invalidatedBy ?? null,
    supersedes: memory.supersedes ?? null,
    embedding: toVectorLiteral(memory.embedding),
  };
}
