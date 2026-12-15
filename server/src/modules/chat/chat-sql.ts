import { sql, type SQL } from 'drizzle-orm';

/**
 * Renders a JS value as a jsonb parameter. Always stringify: node-postgres would turn a JS array into a
 * Postgres array literal instead of JSON. `null` becomes SQL NULL.
 */
export const jsonb = (value: unknown): SQL =>
  value === null || value === undefined ? sql`NULL::jsonb` : sql`${JSON.stringify(value)}::jsonb`;

/** Postgres rejects the NUL character in text/jsonb. Strip it from model/user supplied strings. */
export const stripNul = (value: string): string => value.replaceAll('\u0000', '');

/** Drizzle wraps driver errors in `cause`; check the first levels for a Postgres SQLSTATE. */
export const hasSqlState = (error: unknown, code: string): boolean => {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth += 1) {
    if ((current as { code?: string }).code === code) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
};

/** Renders a string list as a Postgres array literal (`{"A1","A2"}`); cast with `::text[]` in SQL. */
export const toTextArrayLiteral = (values: readonly string[]): string =>
  `{${values.map((value) => `"${stripNul(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')}}`;

/**
 * A created_at value strictly greater than every existing row of the conversation in `table`
 * (`messages` / `agent_events`). `now()` is frozen inside a transaction and clock_timestamp() can tie on
 * coarse clocks, and created_at is the only ordering key, so bump past the newest row by 1 microsecond.
 */
export const nextCreatedAt = (table: 'messages' | 'agent_events', conversationId: string): SQL =>
  sql`GREATEST(
    clock_timestamp(),
    COALESCE((SELECT max(created_at) FROM ${sql.raw(table)} WHERE conversation_id = ${conversationId}::uuid) + interval '1 microsecond', clock_timestamp())
  )`;
