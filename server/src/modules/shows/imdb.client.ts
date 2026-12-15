import axios from 'axios';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/api-error.js';
import type { NewMovieInput, NowPlayingMovie } from './shows.types.js';

const IMDB_BASE_URL = 'https://imdb236.p.rapidapi.com/api/imdb';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_NOW_PLAYING = 30;
const MAX_CAST = 11;

const nullable = <T extends z.ZodType>(schema: T) => schema.nullish().transform((value) => value ?? null);

const popularMovieSchema = z.object({
  id: z.string(),
  originalTitle: nullable(z.string()),
  primaryImage: nullable(z.string()),
  averageRating: nullable(z.number()),
  numVotes: nullable(z.number()),
  releaseDate: nullable(z.string()),
});

const movieDetailsSchema = z.object({
  id: z.string(),
  originalTitle: nullable(z.string()),
  primaryTitle: nullable(z.string()),
  description: nullable(z.string()),
  primaryImage: nullable(z.string()),
  thumbnails: z.array(z.union([z.string(), z.object({ url: z.string() })])).nullish(),
  genres: z.array(z.string()).nullish(),
  cast: z.array(z.record(z.string(), z.unknown())).nullish(),
  runtimeMinutes: nullable(z.number()),
  averageRating: nullable(z.number()),
  releaseDate: nullable(z.string()),
  spokenLanguages: z.array(z.string()).nullish(),
});

export type MovieDetails = z.output<typeof movieDetailsSchema>;

/** The slice of the IMDb provider the shows service depends on. Tests pass a fake. */
export interface ImdbClient {
  fetchNowPlaying(): Promise<NowPlayingMovie[]>;
  fetchMovie(movieId: string): Promise<NewMovieInput>;
}

/** Turns the provider payload into a storable movie. Pure, so it can be tested without HTTP. */
export const toNewMovie = (details: MovieDetails): NewMovieInput => {
  const title = details.originalTitle ?? details.primaryTitle;
  const releaseDate = details.releaseDate?.slice(0, 10);
  if (!title || !releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    throw ApiError.of('PROVIDER_BAD_DATA', { message: 'Movie provider returned incomplete data for this movie' });
  }
  return {
    id: details.id,
    title,
    overview: details.description ?? '',
    posterPath: details.primaryImage ?? '',
    backdropPaths: (details.thumbnails ?? []).map((thumb) => (typeof thumb === 'string' ? thumb : thumb.url)),
    releaseDate,
    originalLanguage: details.spokenLanguages?.[0] ?? null,
    tagline: null,
    voteAverage: Math.round((details.averageRating ?? 0) * 10) / 10,
    runtime: details.runtimeMinutes ?? 0,
    casts: (details.cast ?? []).slice(0, MAX_CAST),
    genres: details.genres ?? [],
  };
};

const providerGet = async <S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>> => {
  if (!env.IMDB_API_KEY || !env.HOST) {
    throw ApiError.of('MOVIE_PROVIDER_UNAVAILABLE');
  }
  let payload: unknown;
  try {
    const response = await axios.get<unknown>(`${IMDB_BASE_URL}${path}`, {
      headers: { 'x-rapidapi-key': env.IMDB_API_KEY, 'x-rapidapi-host': env.HOST },
      timeout: REQUEST_TIMEOUT_MS,
    });
    payload = response.data;
  } catch (error) {
    logger.error('[imdb] request failed', error instanceof Error ? error.message : error);
    const code = (error as { code?: unknown }).code;
    const timedOut = code === 'ECONNABORTED' || code === 'ETIMEDOUT';
    throw ApiError.of(timedOut ? 'UPSTREAM_TIMEOUT' : 'PROVIDER_ERROR', { cause: error, retryAfterSeconds: timedOut ? 5 : undefined });
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    logger.error('[imdb] unexpected response shape', parsed.error.message);
    throw ApiError.of('PROVIDER_BAD_DATA');
  }
  return parsed.data;
};

export const imdbClient: ImdbClient = {
  async fetchNowPlaying() {
    const movies = await providerGet('/most-popular-movies', z.array(popularMovieSchema));
    return movies
      .slice(0, MAX_NOW_PLAYING)
      .flatMap(({ primaryImage, ...rest }) => (primaryImage ? [{ ...rest, primaryImage }] : []));
  },

  async fetchMovie(movieId) {
    const details = await providerGet(`/${encodeURIComponent(movieId)}`, movieDetailsSchema);
    return toNewMovie(details);
  },
};
