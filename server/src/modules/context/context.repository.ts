import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toIso, toNumber } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import type { PastBooking } from './context.types.js';

type PastBookingRow = {
  bookingId: string;
  movieTitle: string | null;
  showStartsAt: string | Date | null;
  seatIds: string[] | null;
  amount: string | number | null;
  createdAt: string | Date;
};

/** Read-only queries the context builder needs that no other repository exposes. */
export const contextRepository = {
  /** The user's most recent paid (CONFIRMED) bookings with their movie title and show time, newest first. */
  async findRecentPaidBookings(userId: string, limit = 3, executor: DbExecutor = db): Promise<PastBooking[]> {
    if (!isUuid(userId)) return [];
    const result = await executor.execute<PastBookingRow>(sql`
      SELECT
        b.id AS "bookingId",
        m.title AS "movieTitle",
        s.starts_at AS "showStartsAt",
        b.seat_ids AS "seatIds",
        b.amount,
        b.created_at AS "createdAt"
      FROM bookings b
      JOIN shows s ON s.id = b.show_id
      JOIN movies m ON m.id = s.movie_id
      WHERE b.user_id = ${userId}::uuid AND b.status = 'CONFIRMED'
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT ${Math.max(1, Math.floor(limit))}
    `);
    return result.rows.map((row) => ({
      bookingId: row.bookingId,
      movieTitle: row.movieTitle || 'Unknown Movie',
      showTime: row.showStartsAt ? new Date(row.showStartsAt).toLocaleString() : 'Recent Show',
      seats: row.seatIds ?? [],
      amount: row.amount === null ? 0 : toNumber(row.amount),
      createdAt: toIso(row.createdAt),
    }));
  },
};

export type ContextRepository = typeof contextRepository;
