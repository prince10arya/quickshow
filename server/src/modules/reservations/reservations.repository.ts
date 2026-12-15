import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toDate, toNumber } from '../../utils/pg-values.js';
import { textArray } from '../inventory/sql-helpers.js';
import type {
  CreateReservationInput,
  ExpiredReservation,
  ReservationDetail,
  ReservationRecord,
  ReservationStatus,
} from './reservations.types.js';

type ReservationRow = {
  _id: string;
  user: string;
  show: string;
  seatIds: string[];
  status: ReservationStatus;
  amount: string;
  expiresAt: string | Date;
  idempotencyKey: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const COLUMNS = sql`
  r.id AS "_id",
  r.user_id AS "user",
  r.show_id AS "show",
  r.seat_ids AS "seatIds",
  r.status,
  r.amount,
  r.expires_at AS "expiresAt",
  r.idempotency_key AS "idempotencyKey",
  r.created_at AS "createdAt",
  r.updated_at AS "updatedAt"
`;

const toRecord = (row: ReservationRow): ReservationRecord => ({
  ...row,
  amount: toNumber(row.amount),
  expiresAt: toDate(row.expiresAt),
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

type DetailRow = ReservationRow & {
  showDateTime: string | Date;
  showPrice: string;
  movieId: string | null;
  movieTitle: string | null;
}

export const reservationsRepository = {
  async insert(input: CreateReservationInput, executor: DbExecutor = db): Promise<ReservationRecord> {
    const result = await executor.execute<ReservationRow>(sql`
      INSERT INTO reservations AS r (id, user_id, show_id, seat_ids, status, amount, expires_at, idempotency_key)
      VALUES (
        ${input.id}::uuid, ${input.userId}::uuid, ${input.showId}::uuid, ${textArray(input.seatIds)},
        'HELD', ${input.amount}, ${input.expiresAt}, ${input.idempotencyKey}
      )
      RETURNING ${COLUMNS}
    `);
    return toRecord(result.rows[0] as ReservationRow);
  },

  async findById(id: string, executor: DbExecutor = db): Promise<ReservationRecord | null> {
    const result = await executor.execute<ReservationRow>(sql`
      SELECT ${COLUMNS} FROM reservations r WHERE r.id = ${id}::uuid
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  async findByIdWithShow(id: string, executor: DbExecutor = db): Promise<ReservationDetail | null> {
    const result = await executor.execute<DetailRow>(sql`
      SELECT ${COLUMNS},
        s.starts_at AS "showDateTime", s.price AS "showPrice",
        m.id AS "movieId", m.title AS "movieTitle"
      FROM reservations r
      JOIN shows s ON s.id = r.show_id
      LEFT JOIN movies m ON m.id = s.movie_id
      WHERE r.id = ${id}::uuid
    `);
    const row = result.rows[0];
    if (!row) return null;
    const { showDateTime, showPrice, movieId, movieTitle, ...reservationRow } = row;
    const { show: showId, ...rest } = toRecord(reservationRow);
    return {
      ...rest,
      show: {
        _id: showId,
        showDateTime: toDate(showDateTime),
        showPrice: toNumber(showPrice),
        movie: movieId && movieTitle ? { _id: movieId, title: movieTitle } : null,
      },
    };
  },

  /** The user's own reservation for a client idempotency key (retries of the same hold request). */
  async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
    executor: DbExecutor = db
  ): Promise<ReservationRecord | null> {
    const result = await executor.execute<ReservationRow>(sql`
      SELECT ${COLUMNS} FROM reservations r
      WHERE r.user_id = ${userId}::uuid AND r.idempotency_key = ${idempotencyKey}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** HELD -> next status. Returns null when the reservation is no longer HELD (lost a race). */
  async transitionFromHeld(
    id: string,
    status: Extract<ReservationStatus, 'CANCELLED' | 'EXPIRED' | 'CONFIRMED'>,
    executor: DbExecutor = db
  ): Promise<ReservationRecord | null> {
    const result = await executor.execute<ReservationRow>(sql`
      UPDATE reservations r
      SET status = ${status}::reservation_status, updated_at = now()
      WHERE r.id = ${id}::uuid AND r.status = 'HELD'
      RETURNING ${COLUMNS}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /**
   * Moves the user's HELD reservations that overlap the given seats to `status`
   * (CONFIRMED after payment, EXPIRED after a failed booking).
   */
  async transitionHeldOverlapping(
    input: { userId: string; showId: string; seatIds: readonly string[]; status: 'CONFIRMED' | 'EXPIRED' },
    executor: DbExecutor = db
  ): Promise<ExpiredReservation[]> {
    const result = await executor.execute<{ id: string; showId: string; seatIds: string[] }>(sql`
      UPDATE reservations
      SET status = ${input.status}::reservation_status, updated_at = now()
      WHERE user_id = ${input.userId}::uuid
        AND show_id = ${input.showId}::uuid
        AND status = 'HELD'
        AND seat_ids && ${textArray(input.seatIds)}
      RETURNING id, show_id AS "showId", seat_ids AS "seatIds"
    `);
    return result.rows;
  },

  /** Flips every HELD reservation whose hold ran out to EXPIRED (uses the partial index on HELD). */
  async expireStale(executor: DbExecutor = db): Promise<ExpiredReservation[]> {
    const result = await executor.execute<ExpiredReservation>(sql`
      UPDATE reservations
      SET status = 'EXPIRED', updated_at = now()
      WHERE status = 'HELD' AND expires_at < now()
      RETURNING id, show_id AS "showId", seat_ids AS "seatIds"
    `);
    return result.rows;
  },
};
