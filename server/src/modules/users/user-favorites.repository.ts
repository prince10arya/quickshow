import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { movieJsonSql, toMovieResponse } from '../shows/movie-projection.js';
import type { MovieJson, MovieResponse } from '../shows/shows.types.js';

export const userFavoritesRepository = {
  async movieExists(movieId: string, executor: DbExecutor = db): Promise<boolean> {
    const result = await executor.execute<{ id: string }>(sql`SELECT id FROM movies WHERE id = ${movieId}`);
    return result.rows.length > 0;
  },

  /** Removes the favourite when it exists. Returns true when a row was deleted. */
  async remove(userId: string, movieId: string, executor: DbExecutor = db): Promise<boolean> {
    const result = await executor.execute<{ movieId: string }>(sql`
      DELETE FROM user_favorites
      WHERE user_id = ${userId}::uuid AND movie_id = ${movieId}
      RETURNING movie_id AS "movieId"
    `);
    return result.rows.length > 0;
  },

  async add(userId: string, movieId: string, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      INSERT INTO user_favorites (user_id, movie_id)
      VALUES (${userId}::uuid, ${movieId})
      ON CONFLICT DO NOTHING
    `);
  },

  /** Favourite movies, most recently added first. */
  async listMovies(userId: string, executor: DbExecutor = db): Promise<MovieResponse[]> {
    const result = await executor.execute<{ movie: MovieJson }>(sql`
      SELECT ${movieJsonSql('m')} AS movie
      FROM user_favorites uf
      JOIN movies m ON m.id = uf.movie_id
      WHERE uf.user_id = ${userId}::uuid
      ORDER BY uf.created_at DESC, m.id ASC
    `);
    return result.rows.map((row) => toMovieResponse(row.movie));
  },
};
