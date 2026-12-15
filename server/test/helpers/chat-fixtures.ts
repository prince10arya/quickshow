/** Row builders for chat/booking-session tests. Import AFTER `startTestDb()` (they load config/db lazily). */

const run = async <T extends Record<string, unknown>>(build: (sql: typeof import('drizzle-orm').sql) => ReturnType<typeof import('drizzle-orm').sql>) => {
  const { db } = await import('../../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  return (await db.execute<T>(build(sql))).rows;
};

let counter = 0;

export const seedUser = async (name = 'Test User'): Promise<string> => {
  counter += 1;
  const rows = await run<{ id: string }>(
    (sql) => sql`INSERT INTO users (name, email, password_hash) VALUES (${name}, ${`u${counter}-${Date.now()}@example.com`}, 'x') RETURNING id`
  );
  return (rows[0] as { id: string }).id;
};

export const seedMovie = async (id = 'tt0816692', title = 'Interstellar'): Promise<string> => {
  await run(
    (sql) => sql`
      INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime)
      VALUES (${id}, ${title}, 'overview', '/poster.jpg', '2014-11-07', 8.6, 169)
      ON CONFLICT (id) DO NOTHING`
  );
  return id;
};

export const seedShow = async (movieId: string): Promise<string> => {
  const rows = await run<{ id: string }>(
    (sql) => sql`INSERT INTO shows (movie_id, starts_at, price) VALUES (${movieId}, now() + interval '1 day', 250) RETURNING id`
  );
  return (rows[0] as { id: string }).id;
};

export const seedConversation = async (userId: string | null = null): Promise<string> => {
  const rows = await run<{ id: string }>(
    (sql) => sql`INSERT INTO conversations (user_id) VALUES (${userId}::uuid) RETURNING id`
  );
  return (rows[0] as { id: string }).id;
};

/**
 * The PGlite socket server drops the connection after a server-side error (FK/unique/check violation), so the
 * next pooled query fails once with ECONNRESET. Call this after a test that provokes a DB error.
 */
export const recoverConnection = async (): Promise<void> => {
  const { db } = await import('../../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await db.execute(sql`SELECT 1`);
      return;
    } catch {
      // connection was reset; the pool opens a fresh one on the next attempt
    }
  }
};
