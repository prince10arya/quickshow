import type { Movie } from '../repositories/movies.repository.js';

export const genreNames = (movie: Pick<Movie, 'genres'>, limit?: number): string[] => {
  const names = movie.genres.map((genre) => genre.name);
  return limit === undefined ? names : names.slice(0, limit);
};

export const roundedRating = (voteAverage: number | null | undefined): number | null =>
  voteAverage ? Number(voteAverage.toFixed(1)) : null;

/** Compact movie card used by the movie-grid widget. */
export const formatMovieSummary = (movie: Movie) => ({
  id: movie._id,
  title: movie.title,
  overview: movie.overview ? `${movie.overview.slice(0, 160)}...` : '',
  poster: movie.poster_path,
  genres: genreNames(movie, 3),
  rating: roundedRating(movie.vote_average),
  runtime: movie.runtime ? `${movie.runtime} mins` : undefined,
});
