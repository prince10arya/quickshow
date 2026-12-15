import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toDate } from '../../utils/pg-values.js';
import type { IdempotencyRecord, IdempotencyStatus } from './idempotency.types.js';

type IdempotencyRow = {
  key: string;
  requestHash: string;
  status: IdempotencyStatus;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: string | Date;
}

const COLUMNS = sql`
  key,
  request_hash AS "requestHash",
  status,
  response_status AS "responseStatus",
  response_body AS "responseBody",
  expires_at AS "expiresAt"
`;

const toRecord = (row: IdempotencyRow): IdempotencyRecord => ({ ...row, expiresAt: toDate(row.expiresAt) });

export const idempotencyRepository = {
  /**
   * Takes the key atomically. It succeeds when the key is new, or when the existing row has
   * already expired (Postgres has no TTL index, so an expired row is simply taken over).
   */
  async tryAcquire(key: string, requestHash: string, expiresAt: Date, executor: DbExecutor = db): Promise<boolean> {
    const result = await executor.execute<{ key: string }>(sql`
      INSERT INTO idempotency_keys AS ik (key, request_hash, status, expires_at)
      VALUES (${key}, ${requestHash}, 'PROCESSING', ${expiresAt})
      ON CONFLICT (key) DO UPDATE
        SET request_hash = EXCLUDED.request_hash,
            status = 'PROCESSING',
            response_status = NULL,
            response_body = NULL,
            expires_at = EXCLUDED.expires_at,
            created_at = now()
        WHERE ik.expires_at < now()
      RETURNING key
    `);
    return result.rows.length > 0;
  },

  /** Returns the live (not expired) record for a key. */
  async findActive(key: string, executor: DbExecutor = db): Promise<IdempotencyRecord | null> {
    const result = await executor.execute<IdempotencyRow>(sql`
      SELECT ${COLUMNS}
      FROM idempotency_keys
      WHERE key = ${key} AND expires_at >= now()
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  async markCompleted(
    key: string,
    responseStatus: number,
    responseBody: unknown,
    executor: DbExecutor = db
  ): Promise<void> {
    await executor.execute(sql`
      UPDATE idempotency_keys
      SET status = 'COMPLETED',
          response_status = ${responseStatus},
          response_body = ${JSON.stringify(responseBody ?? null)}::jsonb
      WHERE key = ${key}
    `);
  },

  /** Drops a key that is still PROCESSING so the client can retry. */
  async deleteProcessing(key: string, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`DELETE FROM idempotency_keys WHERE key = ${key} AND status = 'PROCESSING'`);
  },

  /** Drops a FAILED record so the key can be taken again. */
  async deleteFailed(key: string, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`DELETE FROM idempotency_keys WHERE key = ${key} AND status = 'FAILED'`);
  },

  async purgeExpired(executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ key: string }>(sql`
      DELETE FROM idempotency_keys WHERE expires_at < now() RETURNING key
    `);
    return result.rows.length;
  },

  async deleteAll(executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`DELETE FROM idempotency_keys`);
  },
};
