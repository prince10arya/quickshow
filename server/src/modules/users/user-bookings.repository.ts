import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { BOOKING_COLUMNS, toBookingListItem, type BookingListItem, type BookingRow } from './booking-projection.js';

export const userBookingsRepository = {
  /** Every booking of one user, newest first, with show and movie populated. */
  async listByUser(userId: string, executor: DbExecutor = db): Promise<BookingListItem[]> {
    const result = await executor.execute<BookingRow>(sql`
      SELECT ${BOOKING_COLUMNS}
      FROM bookings b
      JOIN shows s ON s.id = b.show_id
      JOIN movies m ON m.id = s.movie_id
      WHERE b.user_id = ${userId}::uuid
      ORDER BY b.created_at DESC, b.id DESC
    `);
    return result.rows.map(toBookingListItem);
  },

  /** CONFIRMED bookings of one user whose show started before `now`, newest first. */
  async listHistoryByUser(userId: string, now: Date, executor: DbExecutor = db): Promise<BookingListItem[]> {
    const result = await executor.execute<BookingRow>(sql`
      SELECT ${BOOKING_COLUMNS}
      FROM bookings b
      JOIN shows s ON s.id = b.show_id
      JOIN movies m ON m.id = s.movie_id
      WHERE b.user_id = ${userId}::uuid
        AND b.status = 'CONFIRMED'
        AND s.starts_at < ${now.toISOString()}::timestamptz
      ORDER BY b.created_at DESC, b.id DESC
    `);
    return result.rows.map(toBookingListItem);
  },
};
