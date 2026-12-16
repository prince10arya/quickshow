import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { env } from '../../config/env.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';

/** What a booking says about taste, straight from the catalog. */
export interface BookingFacts {
  bookingId: string;
  userId: string;
  showId: string;
  status: string;
  seatIds: string[];
  /** When the booking was confirmed. */
  confirmedAt: Date;
  /** Local hour (0-23) of the show in the cinema's time zone. */
  startHour: number;
  /** Genre names as the catalog spells them. */
  genres: string[];
}

type FactsRow = Omit<BookingFacts, 'confirmedAt' | 'startHour'> & { confirmedAt: string | Date; startHour: number | string };

export const learningFactsRepository = {
  /**
   * Confirmed bookings from the last `sinceDays` days that left no evidence at all. Normally empty: it only finds
   * bookings whose live learning was lost (a crash, a database blip), so they can be learned from again.
   */
  async listUnlearnedConfirmed(sinceDays: number, limit = 200, executor: DbExecutor = db): Promise<string[]> {
    const result = await executor.execute<{ id: string }>(sql`
      SELECT b.id FROM bookings b
      WHERE b.status = 'CONFIRMED' AND b.updated_at > now() - make_interval(days => ${Math.max(1, Math.floor(sinceDays))}::int)
        AND NOT EXISTS (SELECT 1 FROM preference_events e WHERE e.booking_id = b.id)
      ORDER BY b.updated_at DESC LIMIT ${limit}
    `);
    return result.rows.map((row) => row.id);
  },

  async findBookingFacts(bookingId: string, executor: DbExecutor = db): Promise<BookingFacts | null> {
    if (!isUuid(bookingId)) return null;
    const result = await executor.execute<FactsRow>(sql`
      SELECT b.id AS "bookingId", b.user_id AS "userId", b.show_id AS "showId", b.status::text AS status,
             b.seat_ids AS "seatIds", b.updated_at AS "confirmedAt",
             EXTRACT(HOUR FROM s.starts_at AT TIME ZONE ${env.CHAT_TIME_ZONE})::int AS "startHour",
             COALESCE(array_agg(g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS genres
      FROM bookings b
      JOIN shows s ON s.id = b.show_id
      LEFT JOIN movie_genres mg ON mg.movie_id = s.movie_id
      LEFT JOIN genres g ON g.id = mg.genre_id
      WHERE b.id = ${bookingId}::uuid
      GROUP BY b.id, s.starts_at
    `);
    const row = result.rows[0];
    return row ? { ...row, confirmedAt: toDate(row.confirmedAt), startHour: Number(row.startHour) } : null;
  },
};
