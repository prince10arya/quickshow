import { sql, type SQL } from 'drizzle-orm';
import { toIso, toNumber } from '../../utils/pg-values.js';
import type { MovieJson, MovieResponse, ShowJson, ShowResponse } from './shows.types.js';

/**
 * SQL fragment that builds a JSON object for one movie row (alias `alias`), genres included.
 * Shared by every read that needs a populated movie (shows, favourites, bookings, admin).
 * `alias` must be a constant identifier chosen by the caller, never user input.
 */
export const movieJsonSql = (alias: string): SQL => {
  const m = sql.identifier(alias);
  return sql`jsonb_build_object(
    'id', ${m}.id,
    'title', ${m}.title,
    'overview', ${m}.overview,
    'posterPath', ${m}.poster_path,
    'backdropPaths', to_jsonb(${m}.backdrop_paths),
    'releaseDate', ${m}.release_date,
    'originalLanguage', ${m}.original_language,
    'tagline', ${m}.tagline,
    'voteAverage', ${m}.vote_average,
    'runtime', ${m}.runtime,
    'casts', ${m}.casts,
    'createdAt', ${m}.created_at,
    'updatedAt', ${m}.updated_at,
    'genres', COALESCE(
      (SELECT jsonb_agg(g.name ORDER BY g.id)
         FROM movie_genres mg
         JOIN genres g ON g.id = mg.genre_id
        WHERE mg.movie_id = ${m}.id),
      '[]'::jsonb)
  )`;
};

/** SQL fragment that builds a JSON object for one show row with its movie populated. */
export const showJsonSql = (showAlias: string, movieAlias: string): SQL => {
  const s = sql.identifier(showAlias);
  return sql`jsonb_build_object(
    'id', ${s}.id,
    'movieId', ${s}.movie_id,
    'startsAt', ${s}.starts_at,
    'price', ${s}.price,
    'createdAt', ${s}.created_at,
    'updatedAt', ${s}.updated_at,
    'movie', ${movieJsonSql(movieAlias)}
  )`;
};

export const toMovieResponse = (movie: MovieJson): MovieResponse => ({
  _id: movie.id,
  title: movie.title,
  overview: movie.overview,
  poster_path: movie.posterPath,
  backdrop_path: movie.backdropPaths,
  release_date: movie.releaseDate,
  original_language: movie.originalLanguage,
  tagline: movie.tagline,
  genres: movie.genres,
  casts: movie.casts,
  vote_average: toNumber(movie.voteAverage),
  runtime: movie.runtime,
  createdAt: toIso(movie.createdAt),
  updatedAt: toIso(movie.updatedAt),
});

export const toShowResponse = (show: ShowJson): ShowResponse => ({
  _id: show.id,
  movie: toMovieResponse(show.movie),
  showDateTime: toIso(show.startsAt),
  showPrice: toNumber(show.price),
  createdAt: toIso(show.createdAt),
  updatedAt: toIso(show.updatedAt),
});
