import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { SHOW_1, USER_A, USER_B, seedCatalog } from './helpers/booking-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

const testDb: TestDb = await startTestDb();
const { sql } = await import('drizzle-orm');
const { db } = await import('../src/config/db.js');
const { seatHoldStore } = await import('../src/modules/inventory/seat-hold-store.js');
const { globalEventBus } = await import('../src/events/event-bus.js');
const { createDomainEvent } = await import('../src/events/domain-event.js');
const { reservationService, expireStaleReservations } = await import(
  '../src/modules/reservations/reservations.service.js'
);

beforeEach(async () => {
  await testDb.reset();
  await seedCatalog(testDb);
  seatHoldStore.clear();
  globalEventBus.clear();
});
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const expireInDb = (reservationId: string) =>
  db.execute(sql`UPDATE reservations SET expires_at = now() - interval '1 minute' WHERE id = ${reservationId}::uuid`);

test('Reservation Expiry: Expired seat hold is released automatically', async () => {
  const result = await seatHoldStore.holdSeatsAtomic('show_expiry_test', ['A1'], 'res_short', 'user_1', 50);
  assert.equal(result.success, true);
  assert.equal(seatHoldStore.isSeatHeld('show_expiry_test', 'A1'), true);

  await new Promise((resolve) => setTimeout(resolve, 70));

  assert.equal(seatHoldStore.isSeatHeld('show_expiry_test', 'A1'), false);
  assert.equal(seatHoldStore.getSeatHold('show_expiry_test', 'A1'), null);

  const user2 = await seatHoldStore.holdSeatsAtomic('show_expiry_test', ['A1'], 'res_user2', 'user_2', 300_000);
  assert.equal(user2.success, true);
});

test('Domain Events: EventBus publishes events and isolates subscriber errors', async () => {
  const received: string[][] = [];
  globalEventBus.subscribe('BookingConfirmed', (event) => {
    received.push(event.payload.seats);
  });
  globalEventBus.subscribe('BookingConfirmed', () => {
    throw new Error('Downstream email service is down');
  });

  const event = createDomainEvent('BookingConfirmed', 'booking_12345', {
    bookingId: 'booking_12345',
    userId: USER_A,
    showId: SHOW_1,
    amount: 500,
    seats: ['B1', 'B2'],
    paymentDetails: {},
  });

  await assert.doesNotReject(async () => {
    await globalEventBus.publish(event);
  });

  assert.deepEqual(received, [['B1', 'B2']]);
});

test('Domain Events: unsubscribe stops delivery', async () => {
  let calls = 0;
  const off = globalEventBus.subscribe('BookingFailed', () => {
    calls += 1;
  });
  const failed = createDomainEvent('BookingFailed', 'b', { bookingId: 'b', showId: SHOW_1, seats: ['A1'], reason: 'x' });
  await globalEventBus.publish(failed);
  off();
  await globalEventBus.publish(failed);
  assert.equal(calls, 1);
});

test('Reservations: holdSeats stores a HELD row, holds the seats and rejects a competing user with 409', async () => {
  const reservation = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['C1', 'C2'] });
  assert.equal(reservation.status, 'HELD');
  assert.equal(reservation.amount, 500);
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'C1'), true);

  await assert.rejects(
    reservationService.holdSeats({ userId: USER_B, showId: SHOW_1, seatIds: ['C2', 'C3'] }),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 409
  );
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'C3'), false, 'all-or-nothing');
});

test('Reservations: the same idempotency key returns the same reservation', async () => {
  const input = { userId: USER_A, showId: SHOW_1, seatIds: ['D1'], idempotencyKey: 'client-key-1' };
  const first = await reservationService.holdSeats(input);
  const second = await reservationService.holdSeats(input);
  assert.equal(second._id, first._id);
});

test('Reservations: cancel releases the seats; only the owner may cancel', async () => {
  const reservation = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['E1'] });

  await assert.rejects(
    reservationService.cancelReservation(reservation._id, USER_B),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 403
  );

  const cancelled = await reservationService.cancelReservation(reservation._id, USER_A);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'E1'), false);

  await assert.rejects(
    reservationService.cancelReservation(reservation._id, USER_A),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 409
  );
});

test('Reservations: getReservation expires a stale HELD reservation lazily and populates the show', async () => {
  const reservation = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['F1'] });

  const live = await reservationService.getReservation(reservation._id);
  assert.equal(live.status, 'HELD');
  assert.equal(live.show._id, SHOW_1);
  assert.equal(live.show.movie?.title, 'The Matrix');
  assert.equal(live.show.showPrice, 250);

  await expireInDb(reservation._id);
  const stale = await reservationService.getReservation(reservation._id);
  assert.equal(stale.status, 'EXPIRED');
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'F1'), false, 'lazy expiry also frees the hold');

  const stored = await db.execute<{ status: string }>(sql`SELECT status FROM reservations WHERE id = ${reservation._id}::uuid`);
  assert.equal(stored.rows[0]?.status, 'EXPIRED');
});

test('Reservations: expireStaleReservations sweeps only HELD rows past their deadline', async () => {
  const stale = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['G1'] });
  const fresh = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['G2'] });
  await expireInDb(stale._id);

  const events: string[] = [];
  globalEventBus.subscribe('ReservationExpired', (event) => {
    events.push(event.payload.reservationId);
  });

  assert.equal(await expireStaleReservations(), 1);
  assert.deepEqual(events, [stale._id]);

  const rows = await db.execute<{ id: string; status: string }>(sql`SELECT id, status FROM reservations`);
  const statusOf = (id: string) => rows.rows.find((row) => row.id === id)?.status;
  assert.equal(statusOf(stale._id), 'EXPIRED');
  assert.equal(statusOf(fresh._id), 'HELD');

  assert.equal(await expireStaleReservations(), 0, 'a second sweep is a no-op');
});
