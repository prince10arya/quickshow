import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../config/db.js';
import { movieColumns, toMovie, type Movie, type MovieRow } from './movies.repository.js';

/** Show in the legacy JSON shape: `showDateTime` is an ISO string and `showPrice` a number. */
export interface Show {
  _id: string;
  movie: Movie;
  showDateTime: string;
  showPrice: number;
}

type ShowRow = MovieRow & {
  showId: string;
  startsAt: string;
  showPrice: number;
};

const showColumns = sql`
  s.id::text AS "showId",
  to_char(s.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startsAt",
  s.price::float8 AS "showPrice",
  ${movieColumns}`;

const toShow = (row: ShowRow): Show => ({
  _id: row.showId,
  movie: toMovie(row),
  showDateTime: row.startsAt,
  showPrice: row.showPrice,
});

export interface UpcomingShowsFilter {
  movieIds: readonly string[];
  /** `YYYY-MM-DD` evaluated in `timeZone`. */
  date?: string;
  timeZone: string;
  limit: number;
}

export const showsRepository = {
  /** The show with its movie, only while it has not started yet. */
  async findUpcomingById(showId: string, executor: DbExecutor = db): Promise<Show | null> {
    const result = await executor.execute<ShowRow>(sql`
      SELECT ${showColumns}
      FROM shows s
      JOIN movies m ON m.id = s.movie_id
      WHERE s.id = ${showId}::uuid AND s.starts_at >= now()`);
    const row = result.rows[0];
    return row ? toShow(row) : null;
  },

  async findUpcomingByMovieIds(filter: UpcomingShowsFilter, executor: DbExecutor = db): Promise<Show[]> {
    if (filter.movieIds.length === 0) return [];
    const ids = sql.join(
      filter.movieIds.map((id) => sql`${id}`),
      sql`, `
    );
    const dateFilter = filter.date
      ? sql`AND (s.starts_at AT TIME ZONE ${filter.timeZone})::date = ${filter.date}::date`
      : sql``;

    const result = await executor.execute<ShowRow>(sql`
      SELECT ${showColumns}
      FROM shows s
      JOIN movies m ON m.id = s.movie_id
      WHERE s.movie_id IN (${ids}) AND s.starts_at >= now() ${dateFilter}
      ORDER BY s.starts_at ASC
      LIMIT ${filter.limit}`);
    return result.rows.map(toShow);
  },
};
