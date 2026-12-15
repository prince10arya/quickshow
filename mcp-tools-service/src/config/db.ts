import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from './env.js';
import { logger } from './logger.js';

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
});

pool.on('error', (error) => logger.error('[db] idle client error', error.message));

/** Raw-SQL only: no schema is imported so this service stays independent of the server package. */
export const db = drizzle(pool);

/** Anything that can run a statement: the pool-backed `db` or an open transaction. */
export type DbExecutor = typeof db;

export const connectDb = async (): Promise<void> => {
  await pool.query('select 1');
  logger.info('[db] PostgreSQL connected');
};

export const closeDb = async (): Promise<void> => {
  await pool.end();
};
