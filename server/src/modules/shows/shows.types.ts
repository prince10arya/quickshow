/** A movie as the database layer sees it (camelCase, plain JSON values). */
export type MovieJson = {
  id: string;
  title: string;
  overview: string;
  posterPath: string;
  backdropPaths: string[];
  releaseDate: string;
  originalLanguage: string | null;
  tagline: string | null;
  voteAverage: number | string;
  runtime: number;
  casts: Record<string, unknown>[];
  genres: string[];
  createdAt: string;
  updatedAt: string;
};

/** A show (with its movie) as the database layer sees it. */
export type ShowJson = {
  id: string;
  movieId: string;
  startsAt: string;
  price: number | string;
  createdAt: string;
  updatedAt: string;
  movie: MovieJson;
};

/** Movie as the React client reads it. Field names are the legacy Mongo ones. */
export interface MovieResponse {
  _id: string;
  title: string;
  overview: string;
  poster_path: string;
  backdrop_path: string[];
  release_date: string;
  original_language: string | null;
  tagline: string | null;
  /** Genre names. The client renders them directly (`genres.join(' | ')`). */
  genres: string[];
  casts: Record<string, unknown>[];
  vote_average: number;
  runtime: number;
  createdAt: string;
  updatedAt: string;
}

/** Show as the React client reads it, with `movie` populated. */
export interface ShowResponse {
  _id: string;
  movie: MovieResponse;
  showDateTime: string;
  showPrice: number;
  createdAt: string;
  updatedAt: string;
}

/** Entry of `GET /shows/nowshowing`. */
export interface NowPlayingMovie {
  id: string;
  originalTitle: string | null;
  primaryImage: string;
  averageRating: number | null;
  numVotes: number | null;
  releaseDate: string | null;
}

/** Everything needed to store a movie. */
export interface NewMovieInput {
  id: string;
  title: string;
  overview: string;
  posterPath: string;
  backdropPaths: string[];
  releaseDate: string;
  originalLanguage: string | null;
  tagline: string | null;
  voteAverage: number;
  runtime: number;
  casts: Record<string, unknown>[];
  genres: string[];
}

export interface ShowDateInput {
  date: string;
  time: string[];
}

export interface AddShowInput {
  movieId: string;
  showPrice: number;
  showsInput: ShowDateInput[];
}

/** `{ '2026-12-20': [{ time: '2026-12-20T14:00:00.000Z', showId }] }` */
export type ShowTimesByDate = Record<string, { time: string; showId: string }[]>;
