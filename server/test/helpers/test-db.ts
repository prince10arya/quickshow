import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const MIGRATIONS_DIR = join(process.cwd(), 'drizzle', 'migrations');

/**
 * The PGlite socket server drops the connection after a statement error (CHECK/unique violation...),
 * so the next pooled query fails once with ECONNRESET. Ping until the pool has a healthy connection again.
 */
const revivePool = async (): Promise<void> => {
  let db: typeof import('../../src/config/db.js') | undefined;
  try {
    db = await import('../../src/config/db.js');
  } catch {
    return; // nothing imported config/db yet
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await db.pool.query('select 1');
      return;
    } catch {
      // retry: the pool discards the broken connection
    }
  }
};

export interface TestDb {
  /** Truncates every table (keeps the schema). Call between tests. */
  reset: () => Promise<void>;
  /** Runs SQL directly against the in-memory database. */
  exec: (sqlText: string) => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Boots an in-memory Postgres (PGlite + pgvector), applies the real Drizzle migrations,
 * and points DATABASE_URL at it. Call it BEFORE importing any module that imports
 * `config/env.ts` or `config/db.ts`, then load those modules with dynamic `await import(...)`.
 */
export const startTestDb = async (): Promise<TestDb> => {
  const pg = new PGlite({ extensions: { vector } });
  await pg.waitReady;

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const statements = readFileSync(join(MIGRATIONS_DIR, file), 'utf8').split('--> statement-breakpoint');
    for (const statement of statements) {
      if (statement.trim()) await pg.exec(statement);
    }
  }

  const server = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1' });
  await server.start();
  const address = (server as unknown as { server?: { address(): { port: number } } }).server?.address();
  const port = address?.port;
  if (!port) throw new Error('Could not read the PGlite socket port');

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  process.env.DB_POOL_MAX = '1';
  process.env.JWT_SECRET ??= 'test-access-secret';
  process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';

  const tables = await pg.query<{ tablename: string }>(
    `select tablename from pg_tables where schemaname = 'public' and tablename <> '__drizzle_migrations'`
  );
  const tableList = tables.rows.map((row) => `"${row.tablename}"`).join(', ');

  return {
    reset: async () => {
      if (tableList) await pg.exec(`TRUNCATE ${tableList} RESTART IDENTITY CASCADE`);
      await revivePool();
    },
    exec: async (sqlText) => {
      await pg.exec(sqlText);
    },
    stop: async () => {
      await server.stop();
      await pg.close();
    },
  };
};
