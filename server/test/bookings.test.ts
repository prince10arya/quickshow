import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import { SHOW_1, SHOW_2, USER_A, USER_B, seedCatalog } from './helpers/booking-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

process.env.DUMMY_PAYMENT = 'true';
process.env.CLIENT_URL = 'http://client.test'; // env.CLIENT_URL wins over the request origin
const testDb: TestDb = await startTestDb();
const { sql } = await import('drizzle-orm');
const { db } = await import('../src/config/db.js');
const { seatHoldStore } = await import('../src/modules/inventory/seat-hold-store.js');
const { inventoryService } = await import('../src/modules/inventory/inventory.service.js');
const { globalEventBus } = await import('../src/events/event-bus.js');
const { bookingService, expireStaleBookings } = await import('../src/modules/bookings/bookings.service.js');
const { bookingsRepository } = await import('../src/modules/bookings/bookings.repository.js');
const { reservationService } = await import('../src/modules/reservations/reservations.service.js');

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

const isApiError = (statusCode: number) => (error: unknown) =>
  error instanceof Error && 'statusCode' in error && error.statusCode === statusCode;

const statusOf = async (bookingId: string): Promise<string | undefined> =>
  (await db.execute<{ status: string }>(sql`SELECT status FROM bookings WHERE id = ${bookingId}::uuid`)).rows[0]?.status;

const showSeatRows = async (showId: string) =>
  (
    await db.execute<{ seatId: string; bookingId: string }>(
      sql`SELECT seat_id AS "seatId", booking_id AS "bookingId" FROM show_seats WHERE show_id = ${showId}::uuid ORDER BY seat_id`
    )
  ).rows;

/** A PAYMENT_PENDING booking created straight in the database, bypassing the in-memory hold. */
const insertBooking = async (userId: string, showId: string, seatIds: string[]) => {
  const booking = await bookingsRepository.insert({
    userId,
    showId,
    seatIds,
    amount: 250 * seatIds.length,
    expiresAt: new Date(Date.now() + 300_000),
  });
  await bookingsRepository.attachPaymentLink(booking.id, 'http://client/payment/x');
  return booking;
};

describe('createBooking (dummy payment)', () => {
  test('creates a PAYMENT_PENDING booking, holds the seats and returns the payment page url', async () => {
    const result = await bookingService.createBooking({
      userId: USER_A,
      showId: SHOW_1,
      selectedSeats: ['A1', 'A2'],
      origin: 'http://other-origin.test',
    });

    assert.equal(result.success, true);
    assert.equal(result.dummy, true);
    assert.equal(result.url, `http://client.test/payment/${result.bookingId}`);

    const booking = await bookingsRepository.findById(result.bookingId);
    assert.equal(booking?.status, 'PAYMENT_PENDING');
    assert.equal(booking?.amount, 500);
    assert.equal(booking?.isPaid, false);
    assert.equal(booking?.paymentLink, result.url);
    assert.deepEqual(booking?.seatIds, ['A1', 'A2']);
    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'A1'), true);
    // Not yet durable.
    assert.deepEqual(await showSeatRows(SHOW_1), []);
  });

  test('a second customer cannot book seats that are held (409)', async () => {
    await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['A1'] });
    await assert.rejects(
      bookingService.createBooking({ userId: USER_B, showId: SHOW_1, selectedSeats: ['A1', 'A2'] }),
      isApiError(409)
    );
  });

  test('an unknown show is a 404', async () => {
    await assert.rejects(
      bookingService.createBooking({ userId: USER_A, showId: '99999999-9999-4999-8999-999999999999', selectedSeats: ['A1'] }),
      isApiError(404)
    );
  });

  test('an explicit reservation must be the caller\'s and cover the seats', async () => {
    const reservation = await reservationService.holdSeats({ userId: USER_A, showId: SHOW_1, seatIds: ['B1', 'B2'] });

    await assert.rejects(
      bookingService.createBooking({ userId: USER_B, showId: SHOW_1, selectedSeats: ['B1', 'B2'], reservationId: reservation._id }),
      isApiError(409)
    );
    await assert.rejects(
      bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['B1', 'B3'], reservationId: reservation._id }),
      isApiError(409)
    );

    const ok = await bookingService.createBooking({
      userId: USER_A,
      showId: SHOW_1,
      selectedSeats: ['B1', 'B2'],
      reservationId: reservation._id,
    });
    assert.equal(ok.success, true);
  });
});

describe('confirmBooking', () => {
  test('writes the seats and the status in one go, releases the hold and confirms the reservation', async () => {
    const created = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['C3', 'C4'] });
    const events: string[] = [];
    globalEventBus.subscribe('BookingConfirmed', (event) => {
      events.push(event.payload.bookingId);
    });

    const result = await bookingService.confirmBooking(created.bookingId, { provider: 'dummy' });

    assert.equal(result.booking.status, 'CONFIRMED');
    assert.equal(result.booking.isPaid, true);
    assert.equal(result.booking.paymentLink, null);
    assert.deepEqual(
      (await showSeatRows(SHOW_1)).map((row) => [row.seatId, row.bookingId]),
      [['C3', created.bookingId], ['C4', created.bookingId]]
    );
    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'C3'), false, 'the ephemeral hold is released');
    assert.deepEqual(events, [created.bookingId]);

    const reservations = await db.execute<{ status: string }>(sql`SELECT status FROM reservations`);
    assert.deepEqual(reservations.rows.map((row) => row.status), ['CONFIRMED']);
  });

  test('is idempotent: confirming twice (and concurrently) changes nothing and emits one event', async () => {
    const created = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['C1'] });
    let events = 0;
    globalEventBus.subscribe('BookingConfirmed', () => {
      events += 1;
    });

    const results = await Promise.all([
      bookingService.confirmBooking(created.bookingId),
      bookingService.confirmBooking(created.bookingId),
      bookingService.confirmBooking(created.bookingId),
    ]);

    assert.ok(results.every((result) => result.booking.status === 'CONFIRMED'));
    assert.equal(results.filter((result) => result.alreadyConfirmed).length, 2);
    assert.equal(events, 1);
    assert.equal((await showSeatRows(SHOW_1)).length, 1);
  });

  test('double booking: the second confirm for a taken seat fails with 409 and writes nothing', async () => {
    // Both bookings exist because the in-memory hold was lost (restart) or bypassed.
    const first = await insertBooking(USER_A, SHOW_1, ['D1', 'D2']);
    const second = await insertBooking(USER_B, SHOW_1, ['D2', 'D3']);

    await bookingService.confirmBooking(first.id);

    await assert.rejects(bookingService.confirmBooking(second.id), isApiError(409));

    // Nothing of the failed booking leaked: not even its free seat D3.
    assert.deepEqual(
      (await showSeatRows(SHOW_1)).map((row) => [row.seatId, row.bookingId]),
      [['D1', first.id], ['D2', first.id]]
    );
    assert.equal(await statusOf(second.id), 'PAYMENT_PENDING', 'status change rolled back with the seats');
    assert.equal(await statusOf(first.id), 'CONFIRMED');
  });

  test('double booking under concurrency: exactly one of N confirms wins', async () => {
    const bookings = await Promise.all(
      [USER_A, USER_B, USER_A, USER_B].map((userId) => insertBooking(userId, SHOW_1, ['E5']))
    );

    const settled = await Promise.allSettled(bookings.map((booking) => bookingService.confirmBooking(booking.id)));

    assert.equal(settled.filter((outcome) => outcome.status === 'fulfilled').length, 1);
    const rejected = settled.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
    assert.equal(rejected.length, 3);
    assert.ok(rejected.every((outcome) => isApiError(409)(outcome.reason)));
    assert.equal((await showSeatRows(SHOW_1)).length, 1);
  });

  test('the same seat in another show is not a conflict', async () => {
    const one = await insertBooking(USER_A, SHOW_1, ['F1']);
    const two = await insertBooking(USER_B, SHOW_2, ['F1']);
    await bookingService.confirmBooking(one.id);
    await bookingService.confirmBooking(two.id);
    assert.equal((await showSeatRows(SHOW_2)).length, 1);
  });

  test('unknown booking is a 404; a failed booking cannot be confirmed (409)', async () => {
    await assert.rejects(bookingService.confirmBooking('99999999-9999-4999-8999-999999999999'), isApiError(404));

    const created = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['G1'] });
    await bookingService.failBooking(created.bookingId);
    await assert.rejects(bookingService.confirmBooking(created.bookingId), isApiError(409));
    assert.deepEqual(await showSeatRows(SHOW_1), []);
  });
});

describe('failBooking', () => {
  test('fails an unpaid booking, releases the hold, expires the reservation and emits BookingFailed', async () => {
    const created = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['H1', 'H2'] });
    const reasons: string[] = [];
    globalEventBus.subscribe('BookingFailed', (event) => {
      reasons.push(event.payload.reason);
    });

    const failed = await bookingService.failBooking(created.bookingId, 'STRIPE_SESSION_EXPIRED');

    assert.equal(failed?.status, 'FAILED');
    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'H1'), false);
    assert.deepEqual(reasons, ['STRIPE_SESSION_EXPIRED']);
    const reservations = await db.execute<{ status: string }>(sql`SELECT status FROM reservations`);
    assert.deepEqual(reservations.rows.map((row) => row.status), ['EXPIRED']);
    // The seats are bookable again.
    assert.deepEqual(await inventoryService.getOccupiedSeats(SHOW_1), []);
  });

  test('deletes show_seats rows the booking owns, if any', async () => {
    const booking = await insertBooking(USER_A, SHOW_1, ['I1']);
    await db.execute(
      sql`INSERT INTO show_seats (show_id, seat_id, booking_id, user_id) VALUES (${SHOW_1}::uuid, 'I1', ${booking.id}::uuid, ${USER_A}::uuid)`
    );

    await bookingService.failBooking(booking.id);

    assert.deepEqual(await showSeatRows(SHOW_1), []);
    assert.equal(await statusOf(booking.id), 'FAILED');
  });

  test('does nothing for a paid booking, an unknown booking, or a booking that already failed', async () => {
    const created = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['J1'] });
    await bookingService.confirmBooking(created.bookingId);

    assert.equal(await bookingService.failBooking(created.bookingId), null);
    assert.equal(await statusOf(created.bookingId), 'CONFIRMED');
    assert.equal((await showSeatRows(SHOW_1)).length, 1, 'confirmed seats survive');

    assert.equal(await bookingService.failBooking('99999999-9999-4999-8999-999999999999'), null);

    const other = await insertBooking(USER_B, SHOW_2, ['A1']);
    assert.ok(await bookingService.failBooking(other.id));
    assert.equal(await bookingService.failBooking(other.id), null, 'second call is a no-op');
  });

  test('releasing a failed booking never frees a seat another customer now holds', async () => {
    const mine = await insertBooking(USER_A, SHOW_1, ['A5']);
    await seatHoldStore.holdSeatsAtomic(SHOW_1, ['A5'], 'someone-elses-reservation', USER_B, 300_000);

    await bookingService.failBooking(mine.id);

    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'A5'), true);
  });
});

describe('expireStaleBookings', () => {
  test('fails only open bookings past their deadline and releases their holds', async () => {
    const stale = await bookingService.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['B5'] });
    const fresh = await bookingService.createBooking({ userId: USER_B, showId: SHOW_1, selectedSeats: ['B6'] });
    const paid = await insertBooking(USER_A, SHOW_2, ['B7']);
    await bookingService.confirmBooking(paid.id);
    await db.execute(sql`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id IN (${stale.bookingId}::uuid, ${paid.id}::uuid)`);

    const events: string[] = [];
    globalEventBus.subscribe('BookingFailed', (event) => {
      events.push(`${event.payload.bookingId}:${event.payload.reason}`);
    });

    assert.equal(await expireStaleBookings(), 1);

    assert.equal(await statusOf(stale.bookingId), 'FAILED');
    assert.equal(await statusOf(fresh.bookingId), 'PAYMENT_PENDING');
    assert.equal(await statusOf(paid.id), 'CONFIRMED', 'paid bookings are never expired');
    assert.deepEqual(events, [`${stale.bookingId}:TIMEOUT`]);
    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'B5'), false);
    assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'B6'), true);
    assert.equal(await expireStaleBookings(), 0);
  });
});

describe('seat listing (getOccupiedSeats)', () => {
  test('merges durable show_seats rows with live holds, sorted by seat', async () => {
    const paid = await insertBooking(USER_A, SHOW_1, ['C2', 'A9']);
    await bookingService.confirmBooking(paid.id);
    await seatHoldStore.holdSeatsAtomic(SHOW_1, ['B1', 'C2'], 'res-x', USER_B, 300_000);

    assert.deepEqual(await inventoryService.getOccupiedSeats(SHOW_1), ['A9', 'B1', 'C2']);
    assert.deepEqual(await inventoryService.getOccupiedSeats(SHOW_2), [], 'other shows are unaffected');
  });

  test('expired holds disappear from the listing', async () => {
    await seatHoldStore.holdSeatsAtomic(SHOW_1, ['D4'], 'res-y', USER_B, 20);
    assert.deepEqual(await inventoryService.getOccupiedSeats(SHOW_1), ['D4']);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.deepEqual(await inventoryService.getOccupiedSeats(SHOW_1), []);
  });

  test('an unknown show is a 404', async () => {
    await assert.rejects(inventoryService.getOccupiedSeats('99999999-9999-4999-8999-999999999999'), isApiError(404));
  });

  test('checkSeatsAvailability and suggestContiguousSeats respect durable seats and holds', async () => {
    const paid = await insertBooking(USER_A, SHOW_1, ['A1']);
    await bookingService.confirmBooking(paid.id);
    await seatHoldStore.holdSeatsAtomic(SHOW_1, ['A2'], 'res-z', USER_B, 300_000);

    assert.equal(await inventoryService.checkSeatsAvailability(SHOW_1, ['A3']), true);
    assert.equal(await inventoryService.checkSeatsAvailability(SHOW_1, ['A3', 'A2']), false);
    assert.deepEqual(await inventoryService.suggestContiguousSeats(SHOW_1, 3), ['A3', 'A4', 'A5']);
    assert.deepEqual(await inventoryService.suggestContiguousSeats(SHOW_1, 10), []);
  });
});
