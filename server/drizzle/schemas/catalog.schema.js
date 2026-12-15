import {
  pgTable,
  uuid,
  text,
  integer,
  numeric,
  date,
  jsonb,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ts, createdAt, updatedAt } from './_columns.js';
import { usersTable } from './users.schema.js';

export const moviesTable = pgTable(
  'movies',
  {
    id: text('id').primaryKey(), // TMDB id
    title: text('title').notNull(),
    overview: text('overview').notNull(),
    posterPath: text('poster_path').notNull(),
    backdropPaths: text('backdrop_paths').array().notNull().default(sql`'{}'::text[]`),
    releaseDate: date('release_date').notNull(),
    originalLanguage: text('original_language'),
    tagline: text('tagline'),
    voteAverage: numeric('vote_average', { precision: 3, scale: 1 }).notNull(),
    runtime: integer('runtime').notNull(),
    casts: jsonb('casts').notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    titleIdx: index('movies_title_idx').on(t.title),
  })
);

export const genresTable = pgTable('genres', {
  id: integer('id').primaryKey(), // TMDB genre id
  name: text('name').notNull().unique(),
});

export const movieGenresTable = pgTable(
  'movie_genres',
  {
    movieId: text('movie_id')
      .notNull()
      .references(() => moviesTable.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genresTable.id, { onDelete: 'restrict' }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.movieId, t.genreId] }),
    genreIdx: index('movie_genres_genre_idx').on(t.genreId),
  })
);

export const userFavoritesTable = pgTable(
  'user_favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    movieId: text('movie_id')
      .notNull()
      .references(() => moviesTable.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.movieId] }),
  })
);

export const showsTable = pgTable(
  'shows',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    movieId: text('movie_id')
      .notNull()
      .references(() => moviesTable.id, { onDelete: 'restrict' }),
    startsAt: ts('starts_at').notNull(),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    startsIdx: index('shows_starts_at_idx').on(t.startsAt),
    movieStartsIdx: index('shows_movie_starts_idx').on(t.movieId, t.startsAt),
  })
);
