import { db, type Database } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { imdbClient, type ImdbClient } from './imdb.client.js';
import { showsRepository } from './shows.repository.js';
import type {
  AddShowInput,
  MovieResponse,
  NowPlayingMovie,
  ShowDateInput,
  ShowTimesByDate,
} from './shows.types.js';

const CATALOG_LIMIT = 60;

export interface ShowsServiceDeps {
  imdb: ImdbClient;
  database: Database;
  now: () => Date;
}

/** `{ date: '2026-12-20', time: ['14:00'] }` becomes concrete start instants (server-local time, as before). */
export const buildStartTimes = (showsInput: readonly ShowDateInput[]): Date[] =>
  showsInput.flatMap(({ date, time }) =>
    time.map((value) => {
      const startsAt = new Date(`${date}T${value}`);
      if (Number.isNaN(startsAt.getTime())) {
        throw ApiError.of('INVALID_SHOW_TIME', { message: `Invalid show date/time: ${date} ${value}` });
      }
      return startsAt;
    })
  );

/**
 * Rejects any show dated before the movie's release date (both are `YYYY-MM-DD`, so string order is date order).
 * The release day itself is allowed.
 */
export const assertNotBeforeRelease = (releaseDate: string, showsInput: readonly ShowDateInput[]): void => {
  const release = releaseDate.slice(0, 10);
  const early = showsInput.filter(({ date }) => date < release).map(({ date }) => date);
  if (early.length === 0) return;
  throw ApiError.of('SHOW_BEFORE_RELEASE', {
    message: `Movie releases on ${release}. Remove showtimes before that date (${[...new Set(early)].sort().join(', ')}).`,
    details: [{ field: 'showsInput', message: `Earliest allowed date is ${release}.`, location: 'body' }],
  });
};

export const groupShowTimesByDate = (
  shows: readonly { showId: string; startsAt: string }[]
): ShowTimesByDate => {
  const grouped: ShowTimesByDate = {};
  for (const show of shows) {
    const date = show.startsAt.split('T')[0] as string;
    (grouped[date] ??= []).push({ time: show.startsAt, showId: show.showId });
  }
  return grouped;
};

export const createShowsService = (deps: ShowsServiceDeps) => ({
  getNowPlaying(): Promise<NowPlayingMovie[]> {
    return deps.imdb.fetchNowPlaying();
  },

  /** Stores the movie (when new) with its genres, then inserts every show, all in one transaction. */
  async addShow(input: AddShowInput): Promise<{ created: number }> {
    const startTimes = buildStartTimes(input.showsInput);

    // Call the provider before opening the transaction so no connection is held during HTTP.
    const existing = await showsRepository.findMovieById(input.movieId);
    const newMovie = existing ? null : await deps.imdb.fetchMovie(input.movieId);
    const releaseDate = existing?.release_date ?? newMovie?.releaseDate;
    if (releaseDate) assertNotBeforeRelease(releaseDate, input.showsInput);

    const created = await deps.database.transaction(async (tx) => {
      if (newMovie) {
        await showsRepository.insertMovie(newMovie, tx);
        const genreIds = await showsRepository.ensureGenres(newMovie.genres, tx);
        await showsRepository.linkGenres(newMovie.id, genreIds, tx);
      }
      return showsRepository.insertShows(input.movieId, input.showPrice, startTimes, tx);
    });
    return { created };
  },

  getUpcomingMovies(): Promise<MovieResponse[]> {
    return showsRepository.listMoviesWithUpcomingShows(deps.now());
  },

  /** All stored movies for public showcases (login hero), not only those with upcoming shows. */
  getCatalog(): Promise<MovieResponse[]> {
    return showsRepository.listAllMovies(CATALOG_LIMIT);
  },

  async getMovieShows(movieId: string): Promise<{ movie: MovieResponse; dateTime: ShowTimesByDate }> {
    const movie = await showsRepository.findMovieById(movieId);
    if (!movie) throw ApiError.of('MOVIE_NOT_FOUND');
    const shows = await showsRepository.listUpcomingShowTimes(movieId, deps.now());
    return { movie, dateTime: groupShowTimesByDate(shows) };
  },
});

export const showsService = createShowsService({ imdb: imdbClient, database: db, now: () => new Date() });
