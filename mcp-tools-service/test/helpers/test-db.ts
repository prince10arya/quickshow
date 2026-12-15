import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

// The schema is owned by the server package; the tests apply its real migrations.
const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', '..', 'server', 'drizzle', 'migrations');

export interface TestDb {
  /** Truncates every table (keeps the schema). Call between tests. */
  reset: () => Promise<void>;
  /** Runs SQL directly against the in-memory database. */
  exec: (sqlText: string) => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Boots an in-memory Postgres (PGlite + pgvector), applies the server's Drizzle migrations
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

  const tables = await pg.query<{ tablename: string }>(
    `select tablename from pg_tables where schemaname = 'public' and tablename <> '__drizzle_migrations'`
  );
  const tableList = tables.rows.map((row) => `"${row.tablename}"`).join(', ');

  return {
    reset: async () => {
      if (tableList) await pg.exec(`TRUNCATE ${tableList} RESTART IDENTITY CASCADE`);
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
