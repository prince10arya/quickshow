import { sql, type SQL } from 'drizzle-orm';
import { toIso, toIsoOrNull, toNumber } from '../../utils/pg-values.js';
import { showJsonSql, toShowResponse } from '../shows/movie-projection.js';
import type { ShowJson, ShowResponse } from '../shows/shows.types.js';

/** Booking columns plus a populated show (with its movie). Aliases: b = bookings, s = shows, m = movies. */
export const BOOKING_COLUMNS: SQL = sql`
  b.id,
  b.user_id AS "userId",
  b.amount,
  b.seat_ids AS "seatIds",
  b.status,
  b.payment_link AS "paymentLink",
  b.expires_at AS "expiresAt",
  b.created_at AS "createdAt",
  b.updated_at AS "updatedAt",
  ${showJsonSql('s', 'm')} AS show
`;

export type BookingRow = {
  id: string;
  userId: string;
  amount: string | number;
  seatIds: string[];
  status: string;
  paymentLink: string | null;
  expiresAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  show: ShowJson;
};

/** Booking as the React client reads it (legacy Mongo field names). */
export interface BookingListItem {
  _id: string;
  user: string;
  show: ShowResponse;
  amount: number;
  /** Seat ids, e.g. `['A1', 'A2']`. The `Seates` typo is the legacy API name. */
  bookedSeates: string[];
  isPaid: boolean;
  status: string;
  paymentLink: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toBookingListItem = (row: BookingRow): BookingListItem => ({
  _id: row.id,
  user: row.userId,
  show: toShowResponse(row.show),
  amount: toNumber(row.amount),
  bookedSeates: row.seatIds,
  isPaid: row.status === 'CONFIRMED',
  status: row.status,
  paymentLink: row.paymentLink,
  expiresAt: toIsoOrNull(row.expiresAt),
  createdAt: toIso(row.createdAt),
  updatedAt: toIso(row.updatedAt),
});
