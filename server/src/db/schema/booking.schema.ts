import {
  pgTable,
  uuid,
  text,
  numeric,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ts, createdAt, updatedAt } from './_columns.js';
import { bookingStatusEnum, reservationStatusEnum } from './enums.schema.js';
import { usersTable } from './users.schema.js';
import { showsTable } from './catalog.schema.js';

export const bookingsTable = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'restrict' }),
    showId: uuid('show_id')
      .notNull()
      .references(() => showsTable.id, { onDelete: 'restrict' }),
    seatIds: text('seat_ids').array().notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    status: bookingStatusEnum('status').notNull().default('PENDING'),
    paymentLink: text('payment_link'),
    expiresAt: ts('expires_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    userCreatedIdx: index('bookings_user_created_idx').on(t.userId, t.createdAt),
    showIdx: index('bookings_show_idx').on(t.showId),
    pendingExpiryIdx: index('bookings_pending_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} in ('PENDING', 'PAYMENT_PENDING')`),
  })
);

// Confirmed (paid) seats only. Temporary holds stay in Redis (ADR-003).
export const showSeatsTable = pgTable(
  'show_seats',
  {
    showId: uuid('show_id')
      .notNull()
      .references(() => showsTable.id, { onDelete: 'cascade' }),
    seatId: text('seat_id').notNull(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookingsTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.showId, t.seatId] }), // double-booking guard
    bookingIdx: index('show_seats_booking_idx').on(t.bookingId),
  })
);

export const reservationsTable = pgTable(
  'reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'restrict' }),
    showId: uuid('show_id')
      .notNull()
      .references(() => showsTable.id, { onDelete: 'restrict' }),
    seatIds: text('seat_ids').array().notNull(),
    status: reservationStatusEnum('status').notNull().default('HELD'),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    expiresAt: ts('expires_at').notNull(),
    idempotencyKey: text('idempotency_key'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    showStatusIdx: index('reservations_show_status_idx').on(t.showId, t.status),
    heldExpiryIdx: index('reservations_held_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'HELD'`),
    idempotencyUq: uniqueIndex('reservations_idempotency_uq')
      .on(t.userId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
  })
);
