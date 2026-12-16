import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toIso } from '../../utils/pg-values.js';
import { movieJsonSql, toMovieResponse } from './movie-projection.js';
import type { MovieJson, MovieResponse, NewMovieInput } from './shows.types.js';

type MovieRow = {
  movie: MovieJson;
};

export interface UpcomingShowTime {
  showId: string;
  startsAt: string;
}

export const showsRepository = {
  async findMovieById(id: string, executor: DbExecutor = db): Promise<MovieResponse | null> {
    const result = await executor.execute<MovieRow>(sql`
      SELECT ${movieJsonSql('m')} AS movie
      FROM movies m
      WHERE m.id = ${id}
    `);
    const row = result.rows[0];
    return row ? toMovieResponse(row.movie) : null;
  },

  /** Inserts the movie unless it already exists. Returns true when a row was created. */
  async insertMovie(movie: NewMovieInput, executor: DbExecutor = db): Promise<boolean> {
    const result = await executor.execute<{ id: string }>(sql`
      INSERT INTO movies (
        id, title, overview, poster_path, backdrop_paths, release_date,
        original_language, tagline, vote_average, runtime, casts
      )
      VALUES (
        ${movie.id}, ${movie.title}, ${movie.overview}, ${movie.posterPath},
        ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(movie.backdropPaths)}::jsonb)),
        ${movie.releaseDate}::date,
        ${movie.originalLanguage}, ${movie.tagline}, ${movie.voteAverage}::numeric, ${movie.runtime},
        ${JSON.stringify(movie.casts)}::jsonb
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `);
    return result.rows.length > 0;
  },

  /**
   * Finds or creates a genre row per name and returns their ids in input order.
   * The provider only sends names, so new genres get the next free integer id.
   * An advisory lock keeps two concurrent writers from picking the same id.
   */
  async ensureGenres(names: readonly string[], executor: DbExecutor = db): Promise<number[]> {
    const unique = [...new Set(names.map((name) => name.trim()).filter((name) => name.length > 0))];
    if (unique.length === 0) return [];

    await executor.execute(sql`SELECT pg_advisory_xact_lock(hashtext('quickshow:genres'))`);
    const ids: number[] = [];
    for (const name of unique) {
      await executor.execute(sql`
        INSERT INTO genres (id, name)
        SELECT COALESCE(MAX(id), 0) + 1, ${name} FROM genres
        ON CONFLICT (name) DO NOTHING
      `);
      const found = await executor.execute<{ id: number }>(sql`SELECT id FROM genres WHERE name = ${name}`);
      const id = found.rows[0]?.id;
      if (id !== undefined) ids.push(id);
    }
    return ids;
  },

  async linkGenres(movieId: string, genreIds: readonly number[], executor: DbExecutor = db): Promise<void> {
    if (genreIds.length === 0) return;
    const values = sql.join(
      genreIds.map((genreId) => sql`(${movieId}, ${genreId})`),
      sql`, `
    );
    await executor.execute(sql`
      INSERT INTO movie_genres (movie_id, genre_id)
      VALUES ${values}
      ON CONFLICT DO NOTHING
    `);
  },

  async insertShows(
    movieId: string,
    price: number,
    startsAt: readonly Date[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (startsAt.length === 0) return 0;
    const values = sql.join(
      startsAt.map((date) => sql`(${movieId}, ${date.toISOString()}::timestamptz, ${price}::numeric)`),
      sql`, `
    );
    const result = await executor.execute<{ id: string }>(sql`
      INSERT INTO shows (movie_id, starts_at, price)
      VALUES ${values}
      RETURNING id
    `);
    return result.rows.length;
  },

  /** Movies that still have a show at or after `now`, soonest show first. Each movie appears once. */
  async listMoviesWithUpcomingShows(now: Date, executor: DbExecutor = db): Promise<MovieResponse[]> {
    const result = await executor.execute<MovieRow>(sql`
      SELECT ${movieJsonSql('m')} AS movie
      FROM movies m
      JOIN (
        SELECT movie_id, MIN(starts_at) AS first_show
        FROM shows
        WHERE starts_at >= ${now.toISOString()}::timestamptz
        GROUP BY movie_id
      ) upcoming ON upcoming.movie_id = m.id
      ORDER BY upcoming.first_show ASC, m.id ASC
    `);
    return result.rows.map((row) => toMovieResponse(row.movie));
  },

  /** Every stored movie that has a description, newest release first, whether or not it has a show. */
  async listAllMovies(limit: number, executor: DbExecutor = db): Promise<MovieResponse[]> {
    const result = await executor.execute<MovieRow>(sql`
      SELECT ${movieJsonSql('m')} AS movie
      FROM movies m
      WHERE m.overview <> ''
      ORDER BY m.release_date DESC, m.id ASC
      LIMIT ${limit}
    `);
    return result.rows.map((row) => toMovieResponse(row.movie));
  },

  async listUpcomingShowTimes(movieId: string, now: Date, executor: DbExecutor = db): Promise<UpcomingShowTime[]> {
    const result = await executor.execute<{ showId: string; startsAt: string | Date }>(sql`
      SELECT id AS "showId", starts_at AS "startsAt"
      FROM shows
      WHERE movie_id = ${movieId} AND starts_at >= ${now.toISOString()}::timestamptz
      ORDER BY starts_at ASC
    `);
    return result.rows.map((row) => ({ showId: row.showId, startsAt: toIso(row.startsAt) }));
  },
};
