/**
 * Drizzle's node-postgres driver returns timestamptz/timestamp/date columns as plain strings
 * (for example "2026-12-15 10:10:55.184+00") and numeric columns as strings too.
 * Repositories use these helpers to turn raw rows into proper JS values.
 */

export const toDate = (value: string | Date): Date => (value instanceof Date ? value : new Date(value));

export const toIso = (value: string | Date): string => toDate(value).toISOString();

export const toIsoOrNull = (value: string | Date | null): string | null => (value === null ? null : toIso(value));

/** numeric(…) comes back as a string such as "250.00". */
export const toNumber = (value: string | number): number => (typeof value === 'number' ? value : Number(value));

/** Renders a number[] as a pgvector literal: `[0.1,0.2]`. Cast it with `::vector` in SQL. */
export const toVectorLiteral = (vector: readonly number[]): string => `[${vector.join(',')}]`;
