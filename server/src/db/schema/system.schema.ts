import { pgTable, text, numeric, integer, jsonb, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ts, createdAt, updatedAt } from './_columns.js';

export const aiUsageTable = pgTable(
  'ai_usage',
  {
    month: text('month').primaryKey(), // 'YYYY-MM'
    spentUsd: numeric('spent_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    updatedAt: updatedAt(),
  },
  (t) => ({
    monthFormat: check('ai_usage_month_format', sql`${t.month} ~ '^[0-9]{4}-[0-9]{2}$'`),
  })
);

// Replaces the in-memory Map in modules/shared/idempotency/idempotency.service.js
export const idempotencyKeysTable = pgTable(
  'idempotency_keys',
  {
    key: text('key').primaryKey(),
    requestHash: text('request_hash').notNull(),
    status: text('status').notNull(), // PROCESSING | COMPLETED | FAILED
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => ({
    expiresIdx: index('idempotency_keys_expires_idx').on(t.expiresAt),
    statusCheck: check(
      'idempotency_keys_status_check',
      sql`${t.status} in ('PROCESSING', 'COMPLETED', 'FAILED')`
    ),
  })
);
