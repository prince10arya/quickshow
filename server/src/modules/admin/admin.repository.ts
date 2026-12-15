import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toNumber } from '../../utils/pg-values.js';
import { showJsonSql, toShowResponse } from '../shows/movie-projection.js';
import type { ShowJson } from '../shows/shows.types.js';
import { BOOKING_COLUMNS, toBookingListItem, type BookingRow } from '../users/booking-projection.js';
import type { AdminBooking, AdminShow, BookingUser } from './admin.types.js';

type AdminShowRow = {
  show: ShowJson;
  occupiedSeats: Record<string, string>;
};

type AdminBookingRow = BookingRow & { bookingUser: BookingUser };

export const adminRepository = {
  /** Count and revenue of CONFIRMED (paid) bookings. */
  async getConfirmedBookingStats(executor: DbExecutor = db): Promise<{ totalBooking: number; totalRevenue: number }> {
    const result = await executor.execute<{ total: number; revenue: string }>(sql`
      SELECT COUNT(*)::int AS total, COALESCE(SUM(amount), 0)::text AS revenue
      FROM bookings
      WHERE status = 'CONFIRMED'
    `);
    const row = result.rows[0];
    return { totalBooking: row?.total ?? 0, totalRevenue: row ? toNumber(row.revenue) : 0 };
  },

  /** Shows starting at or after `now`, soonest first, with movie and sold seats. */
  async listUpcomingShows(now: Date, executor: DbExecutor = db): Promise<AdminShow[]> {
    const result = await executor.execute<AdminShowRow>(sql`
      SELECT
        ${showJsonSql('s', 'm')} AS show,
        COALESCE(
          (SELECT jsonb_object_agg(ss.seat_id, ss.user_id) FROM show_seats ss WHERE ss.show_id = s.id),
          '{}'::jsonb
        ) AS "occupiedSeats"
      FROM shows s
      JOIN movies m ON m.id = s.movie_id
      WHERE s.starts_at >= ${now.toISOString()}::timestamptz
      ORDER BY s.starts_at ASC, s.id ASC
    `);
    return result.rows.map((row) => ({ ...toShowResponse(row.show), occupiedSeats: row.occupiedSeats }));
  },

  /** Every booking of every user, newest first, with user, show and movie populated. */
  async listAllBookings(executor: DbExecutor = db): Promise<AdminBooking[]> {
    const result = await executor.execute<AdminBookingRow>(sql`
      SELECT
        ${BOOKING_COLUMNS},
        jsonb_build_object('_id', u.id, 'name', u.name, 'email', u.email, 'image', u.image, 'role', u.role) AS "bookingUser"
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      JOIN shows s ON s.id = b.show_id
      JOIN movies m ON m.id = s.movie_id
      ORDER BY b.created_at DESC, b.id DESC
    `);
    return result.rows.map((row) => {
      const { user: _userId, ...item } = toBookingListItem(row);
      return { ...item, user: row.bookingUser, bookedSeats: item.bookedSeates };
    });
  },
};
