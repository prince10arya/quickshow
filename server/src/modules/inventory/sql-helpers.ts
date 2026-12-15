import { sql, type SQL } from 'drizzle-orm';

/**
 * Renders a JS string array as a Postgres `text[]` parameter list.
 * Drizzle expands a bare array into `($1, $2)` (a record), so arrays need an explicit ARRAY[...] constructor.
 */
export const textArray = (values: readonly string[]): SQL =>
  values.length === 0
    ? sql`ARRAY[]::text[]`
    : sql`ARRAY[${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `
      )}]::text[]`;
