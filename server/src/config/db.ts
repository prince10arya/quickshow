import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../db/schema/index.js';
import { env } from './env.js';
import { logger } from './logger.js';

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
});

pool.on('error', (error) => logger.error('[db] idle client error', error.message));

export const db = drizzle(pool, { schema });

/** The root database handle. */
export type Database = typeof db;
/** A transaction handle passed to the callback of `db.transaction`. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Anything that can run a statement: the pool-backed `db` or an open transaction. */
export type DbExecutor = Database | Transaction;

export const connectDb = async (): Promise<void> => {
  await pool.query('select 1');
  logger.info('[db] PostgreSQL connected');
};

export const closeDb = async (): Promise<void> => {
  await pool.end();
};
