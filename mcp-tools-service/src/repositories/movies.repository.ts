import { sql, type SQL } from 'drizzle-orm';
import { db, type DbExecutor } from '../config/db.js';

export interface Genre {
  id: number;
  name: string;
}

/** Movie in the legacy (Mongo-era) JSON shape the tools and client were built against. */
export interface Movie {
  _id: string;
  title: string;
  overview: string;
  poster_path: string;
  backdrop_path: string[];
  release_date: string;
  original_language: string | null;
  tagline: string | null;
  genres: Genre[];
  casts: unknown;
  vote_average: number;
  runtime: number;
}

export type MovieRow = {
  movieId: string;
  title: string;
  overview: string;
  posterPath: string;
  backdropPaths: string[];
  releaseDate: string;
  originalLanguage: string | null;
  tagline: string | null;
  genres: Genre[];
  casts: unknown;
  voteAverage: number;
  runtime: number;
};

/** Column list for a movies row aliased `m`; shared by every query that returns a movie. */
export const movieColumns: SQL = sql`
  m.id AS "movieId",
  m.title,
  m.overview,
  m.poster_path AS "posterPath",
  m.backdrop_paths AS "backdropPaths",
  m.release_date::text AS "releaseDate",
  m.original_language AS "originalLanguage",
  m.tagline,
  m.vote_average::float8 AS "voteAverage",
  m.runtime,
  m.casts,
  COALESCE(
    (
      SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) ORDER BY g.id)
      FROM movie_genres mg
      JOIN genres g ON g.id = mg.genre_id
      WHERE mg.movie_id = m.id
    ),
    '[]'::jsonb
  ) AS genres`;

export const toMovie = (row: MovieRow): Movie => ({
  _id: row.movieId,
  title: row.title,
  overview: row.overview,
  poster_path: row.posterPath,
  backdrop_path: row.backdropPaths,
  release_date: row.releaseDate,
  original_language: row.originalLanguage,
  tagline: row.tagline,
  genres: row.genres,
  casts: row.casts,
  vote_average: row.voteAverage,
  runtime: row.runtime,
});

/** Escapes `%`, `_` and `\` so user text is matched literally inside ILIKE. */
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

export const moviesRepository = {
  async findById(id: string, executor: DbExecutor = db): Promise<Movie | null> {
    const result = await executor.execute<MovieRow>(
      sql`SELECT ${movieColumns} FROM movies m WHERE m.id = ${id}`
    );
    const row = result.rows[0];
    return row ? toMovie(row) : null;
  },

  async findFirstByTitle(title: string, executor: DbExecutor = db): Promise<Movie | null> {
    const pattern = `%${escapeLike(title)}%`;
    const result = await executor.execute<MovieRow>(
      sql`SELECT ${movieColumns} FROM movies m WHERE m.title ILIKE ${pattern} ORDER BY m.vote_average DESC, m.title LIMIT 1`
    );
    const row = result.rows[0];
    return row ? toMovie(row) : null;
  },

  /** Movies whose title contains `query` (case-insensitive); an empty query matches every movie. */
  async searchByTitle(query: string, limit: number, executor: DbExecutor = db): Promise<Movie[]> {
    const pattern = `%${escapeLike(query)}%`;
    const result = await executor.execute<MovieRow>(
      sql`SELECT ${movieColumns} FROM movies m WHERE m.title ILIKE ${pattern} ORDER BY m.vote_average DESC, m.title LIMIT ${limit}`
    );
    return result.rows.map(toMovie);
  },

  async listByGenre(genre: string, limit: number, executor: DbExecutor = db): Promise<Movie[]> {
    const pattern = `%${escapeLike(genre)}%`;
    const result = await executor.execute<MovieRow>(sql`
      SELECT ${movieColumns}
      FROM movies m
      WHERE EXISTS (
        SELECT 1 FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id
        WHERE mg.movie_id = m.id AND g.name ILIKE ${pattern}
      )
      ORDER BY m.vote_average DESC, m.title
      LIMIT ${limit}`);
    return result.rows.map(toMovie);
  },

  /** Movies that have at least one show that has not started yet. */
  async listWithUpcomingShows(limit: number, executor: DbExecutor = db): Promise<Movie[]> {
    const result = await executor.execute<MovieRow>(sql`
      SELECT ${movieColumns}
      FROM movies m
      WHERE EXISTS (SELECT 1 FROM shows s WHERE s.movie_id = m.id AND s.starts_at >= now())
      ORDER BY m.vote_average DESC, m.title
      LIMIT ${limit}`);
    return result.rows.map(toMovie);
  },

  async listTopRated(limit: number, executor: DbExecutor = db): Promise<Movie[]> {
    const result = await executor.execute<MovieRow>(
      sql`SELECT ${movieColumns} FROM movies m ORDER BY m.vote_average DESC, m.title LIMIT ${limit}`
    );
    return result.rows.map(toMovie);
  },
};
