import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { SHOW_1, USER_A, seedCatalog } from './helpers/booking-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

process.env.DUMMY_PAYMENT = 'false';
process.env.STRIPE_SECRET_KEY = 'sk_test_fake'; // never used: the gateway is faked
process.env.CLIENT_URL = 'http://client.test';
const testDb: TestDb = await startTestDb();
const { sql } = await import('drizzle-orm');
const { db } = await import('../src/config/db.js');
const { seatHoldStore } = await import('../src/modules/inventory/seat-hold-store.js');
const { globalEventBus } = await import('../src/events/event-bus.js');
const { BookingService } = await import('../src/modules/bookings/bookings.service.js');
const { bookingsRepository } = await import('../src/modules/bookings/bookings.repository.js');
type CheckoutSessionInput = import('../src/modules/bookings/bookings.types.js').CheckoutSessionInput;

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

test('Stripe flow: creates a checkout session carrying metadata.bookingId and stores its url', async () => {
  const sessions: CheckoutSessionInput[] = [];
  const service = new BookingService(undefined, undefined, undefined, {
    async createCheckoutSession(input) {
      sessions.push(input);
      return { url: 'https://checkout.stripe.test/s_1' };
    },
  });

  const result = await service.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['A1', 'A2'], origin: 'http://o.test' });

  assert.equal(result.url, 'https://checkout.stripe.test/s_1');
  assert.equal(result.dummy, undefined);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]?.bookingId, result.bookingId);
  assert.equal(sessions[0]?.showId, SHOW_1);
  assert.equal(sessions[0]?.amount, 500);
  assert.equal(sessions[0]?.productName, 'The Matrix');

  const booking = await bookingsRepository.findById(result.bookingId);
  assert.equal(booking?.status, 'PAYMENT_PENDING');
  assert.equal(booking?.paymentLink, 'https://checkout.stripe.test/s_1');
});

test('Stripe flow: when the checkout session cannot be created the booking fails and the seats are released', async () => {
  const service = new BookingService(undefined, undefined, undefined, {
    async createCheckoutSession() {
      throw new Error('stripe is down');
    },
  });

  await assert.rejects(service.createBooking({ userId: USER_A, showId: SHOW_1, selectedSeats: ['B1'] }), /stripe is down/);

  const rows = await db.execute<{ status: string }>(sql`SELECT status FROM bookings`);
  assert.deepEqual(rows.rows.map((row) => row.status), ['FAILED']);
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'B1'), false);
});
