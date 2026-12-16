import { sql, type SQL } from 'drizzle-orm';
import { db, type DbExecutor } from '../config/db.js';
import { movieColumns, toMovie, type Movie, type MovieRow } from './movies.repository.js';

export type BookingScope = 'upcoming' | 'past' | 'all';

export interface UserBooking {
  bookingId: string;
  /** CONFIRMED, or PENDING / PAYMENT_PENDING while the payment window is still open. */
  status: string;
  seats: string[];
  amount: number;
  /** When an unpaid booking is released. `null` once paid. */
  payBy: string | null;
  showId: string;
  startsAt: string;
  movie: Movie;
}

type BookingRow = MovieRow & {
  bookingId: string;
  status: string;
  seats: string[];
  amount: number;
  payBy: string | null;
  showId: string;
  startsAt: string;
};

const isoUtc = (column: string): SQL =>
  sql`to_char(${sql.raw(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const bookingsRepository = {
  /**
   * One user's paid bookings, plus unpaid ones whose payment window is still open. Failed, cancelled and refunded
   * bookings are left out. Upcoming shows come soonest first; past shows most recent first.
   */
  async findByUser(
    userId: string,
    { scope, limit }: { scope: BookingScope; limit: number },
    executor: DbExecutor = db
  ): Promise<UserBooking[]> {
    const when =
      scope === 'upcoming' ? sql`AND s.starts_at >= now()` : scope === 'past' ? sql`AND s.starts_at < now()` : sql``;
    // Upcoming shows first, soonest first; then past shows, most recent first.
    const order = sql`(s.starts_at < now()), ABS(EXTRACT(EPOCH FROM (s.starts_at - now())))`;

    const result = await executor.execute<BookingRow>(sql`
      SELECT
        b.id::text AS "bookingId",
        b.status::text AS status,
        b.seat_ids AS seats,
        b.amount::float8 AS amount,
        CASE WHEN b.status = 'CONFIRMED' THEN NULL ELSE ${isoUtc('b.expires_at')} END AS "payBy",
        s.id::text AS "showId",
        ${isoUtc('s.starts_at')} AS "startsAt",
        ${movieColumns}
      FROM bookings b
      JOIN shows s ON s.id = b.show_id
      JOIN movies m ON m.id = s.movie_id
      WHERE b.user_id = ${userId}::uuid
        AND (b.status = 'CONFIRMED' OR (b.status IN ('PENDING', 'PAYMENT_PENDING') AND b.expires_at > now()))
        ${when}
      ORDER BY ${order}
      LIMIT ${limit}`);

    return result.rows.map((row) => ({
      bookingId: row.bookingId,
      status: row.status,
      seats: [...row.seats].sort(),
      amount: row.amount,
      payBy: row.payBy,
      showId: row.showId,
      startsAt: row.startsAt,
      movie: toMovie(row),
    }));
  },
};
