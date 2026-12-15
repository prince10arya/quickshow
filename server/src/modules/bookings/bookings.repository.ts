import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toDate, toNumber } from '../../utils/pg-values.js';
import { textArray } from '../inventory/sql-helpers.js';
import type { BookingStatus } from './booking-state-machine.js';
import type { BookingRecord, CreateBookingRecordInput, ExpiredBooking } from './bookings.types.js';

type BookingRow = {
  id: string;
  userId: string;
  showId: string;
  seatIds: string[];
  amount: string;
  status: BookingStatus;
  paymentLink: string | null;
  expiresAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const COLUMNS = sql`
  id,
  user_id AS "userId",
  show_id AS "showId",
  seat_ids AS "seatIds",
  amount,
  status,
  payment_link AS "paymentLink",
  expires_at AS "expiresAt",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const toRecord = (row: BookingRow): BookingRecord => ({
  ...row,
  amount: toNumber(row.amount),
  expiresAt: row.expiresAt === null ? null : toDate(row.expiresAt),
  isPaid: row.status === 'CONFIRMED',
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

/** Walks the `cause` chain (Drizzle wraps driver errors) looking for a Postgres unique violation. */
export const isUniqueViolation = (error: unknown): boolean => {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if ((current as { code?: unknown }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
};

export const bookingsRepository = {
  async insert(input: CreateBookingRecordInput, executor: DbExecutor = db): Promise<BookingRecord> {
    const result = await executor.execute<BookingRow>(sql`
      INSERT INTO bookings (user_id, show_id, seat_ids, amount, expires_at)
      VALUES (${input.userId}::uuid, ${input.showId}::uuid, ${textArray(input.seatIds)}, ${input.amount}, ${input.expiresAt})
      RETURNING ${COLUMNS}
    `);
    return toRecord(result.rows[0] as BookingRow);
  },

  async findById(id: string, executor: DbExecutor = db): Promise<BookingRecord | null> {
    const result = await executor.execute<BookingRow>(sql`SELECT ${COLUMNS} FROM bookings WHERE id = ${id}::uuid`);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Locks the row for the rest of the transaction so confirm / fail / expiry serialize. */
  async findByIdForUpdate(id: string, executor: DbExecutor): Promise<BookingRecord | null> {
    const result = await executor.execute<BookingRow>(sql`
      SELECT ${COLUMNS} FROM bookings WHERE id = ${id}::uuid FOR UPDATE
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Attaches the payment link and moves PENDING -> PAYMENT_PENDING. */
  async attachPaymentLink(id: string, paymentLink: string, executor: DbExecutor = db): Promise<BookingRecord | null> {
    const result = await executor.execute<BookingRow>(sql`
      UPDATE bookings
      SET payment_link = ${paymentLink}, status = 'PAYMENT_PENDING', updated_at = now()
      WHERE id = ${id}::uuid AND status = 'PENDING'
      RETURNING ${COLUMNS}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Sets the status. Callers validate the transition first (see booking-state-machine.ts). */
  async updateStatus(
    id: string,
    status: BookingStatus,
    options: { clearPaymentLink?: boolean } = {},
    executor: DbExecutor = db
  ): Promise<BookingRecord> {
    const result = await executor.execute<BookingRow>(sql`
      UPDATE bookings
      SET status = ${status}::booking_status,
          payment_link = CASE WHEN ${options.clearPaymentLink ?? false}::boolean THEN NULL ELSE payment_link END,
          updated_at = now()
      WHERE id = ${id}::uuid
      RETURNING ${COLUMNS}
    `);
    return toRecord(result.rows[0] as BookingRow);
  },

  /**
   * Writes the booking's seats to `show_seats`. The primary key (show_id, seat_id) is the
   * double-booking guard: a taken seat raises a unique violation (23505), which aborts the
   * whole statement, so no seat of this booking is written.
   */
  async insertShowSeats(
    booking: Pick<BookingRecord, 'id' | 'userId' | 'showId' | 'seatIds'>,
    executor: DbExecutor
  ): Promise<void> {
    await executor.execute(sql`
      INSERT INTO show_seats (show_id, seat_id, booking_id, user_id)
      SELECT ${booking.showId}::uuid, seat_id, ${booking.id}::uuid, ${booking.userId}::uuid
      FROM unnest(${textArray(booking.seatIds)}) AS seat_id
    `);
  },

  async deleteShowSeats(bookingId: string, executor: DbExecutor): Promise<number> {
    const result = await executor.execute<{ seatId: string }>(sql`
      DELETE FROM show_seats WHERE booking_id = ${bookingId}::uuid RETURNING seat_id AS "seatId"
    `);
    return result.rows.length;
  },

  async listShowSeatIds(bookingId: string, executor: DbExecutor = db): Promise<string[]> {
    const result = await executor.execute<{ seatId: string }>(sql`
      SELECT seat_id AS "seatId" FROM show_seats WHERE booking_id = ${bookingId}::uuid ORDER BY seat_id
    `);
    return result.rows.map((row) => row.seatId);
  },

  /** PENDING / PAYMENT_PENDING bookings past their deadline -> FAILED (uses the partial index). */
  async failStale(executor: DbExecutor): Promise<ExpiredBooking[]> {
    const result = await executor.execute<ExpiredBooking>(sql`
      UPDATE bookings
      SET status = 'FAILED', updated_at = now()
      WHERE status IN ('PENDING', 'PAYMENT_PENDING') AND expires_at < now()
      RETURNING id, user_id AS "userId", show_id AS "showId", seat_ids AS "seatIds"
    `);
    return result.rows;
  },
};
