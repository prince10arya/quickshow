import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { SHOW_1, USER_A, seedCatalog } from './helpers/booking-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

process.env.DUMMY_PAYMENT = 'false';
process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
const testDb: TestDb = await startTestDb();
const { default: express } = await import('express');
const { default: Stripe } = await import('stripe');
const { sql } = await import('drizzle-orm');
const { db } = await import('../src/config/db.js');
const { stripeWebhookHandler } = await import('../src/modules/bookings/stripe-webhook.controller.js');
const { bookingService } = await import('../src/modules/bookings/bookings.service.js');
const { bookingsRepository } = await import('../src/modules/bookings/bookings.repository.js');
const { seatHoldStore } = await import('../src/modules/inventory/seat-hold-store.js');

let server: Server;
let base = '';
const stripe = new Stripe('sk_test_fake');

before(async () => {
  const app = express();
  app.use('/api/stripe', express.raw({ type: 'application/json' }), stripeWebhookHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
beforeEach(async () => {
  await testDb.reset();
  await seedCatalog(testDb);
  seatHoldStore.clear();
});
after(async () => {
  server.close();
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const sendEvent = async (type: string, session: Record<string, unknown>, id = `evt_${Math.random().toString(36).slice(2)}`, secret = 'whsec_test_secret') => {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object: { id: 'cs_1', object: 'checkout.session', ...session } } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(`${base}/api/stripe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null, id };
};

const statusOf = async (bookingId: string) =>
  (await db.execute<{ status: string }>(sql`SELECT status FROM bookings WHERE id = ${bookingId}::uuid`)).rows[0]?.status;

const openBooking = async (seats: string[]) => {
  const booking = await bookingsRepository.insert({ userId: USER_A, showId: SHOW_1, seatIds: seats, amount: 250, expiresAt: new Date(Date.now() + 300_000) });
  await bookingsRepository.attachPaymentLink(booking.id, 'https://checkout.test');
  return booking;
};

test('rejects a bad signature with 400', async () => {
  const res = await sendEvent('checkout.session.completed', {}, 'evt_bad', 'whsec_wrong');
  assert.equal(res.status, 400);
});

test('checkout.session.completed (paid) confirms the booking; a redelivery is deduplicated', async () => {
  const booking = await openBooking(['A1']);
  const session = { payment_status: 'paid', metadata: { bookingId: booking.id } };

  const first = await sendEvent('checkout.session.completed', session, 'evt_same');
  assert.equal(first.status, 200);
  assert.equal(await statusOf(booking.id), 'CONFIRMED');

  const again = await sendEvent('checkout.session.completed', session, 'evt_same');
  assert.equal(again.status, 200);
  assert.equal(again.body?.deduplicated, true);
});

test('checkout.session.completed with payment_status unpaid waits for the async event', async () => {
  const booking = await openBooking(['A2']);
  await sendEvent('checkout.session.completed', { payment_status: 'unpaid', metadata: { bookingId: booking.id } });
  assert.equal(await statusOf(booking.id), 'PAYMENT_PENDING');

  await sendEvent('checkout.session.async_payment_succeeded', { metadata: { bookingId: booking.id } });
  assert.equal(await statusOf(booking.id), 'CONFIRMED');
});

test('checkout.session.expired fails the booking', async () => {
  const booking = await openBooking(['A3']);
  const res = await sendEvent('checkout.session.expired', { metadata: { bookingId: booking.id } });
  assert.equal(res.status, 200);
  assert.equal(await statusOf(booking.id), 'FAILED');
});

test('a missing bookingId on a paid session is a 400 and the event can be retried', async () => {
  const res = await sendEvent('checkout.session.completed', { payment_status: 'paid', metadata: {} }, 'evt_nometa');
  assert.equal(res.status, 400);
  const retry = await sendEvent('checkout.session.completed', { payment_status: 'paid', metadata: {} }, 'evt_nometa');
  assert.equal(retry.status, 400, 'not deduplicated: the key was released');
});

test('a seat conflict is acknowledged with 200 (retrying cannot help) and nothing is written', async () => {
  const first = await openBooking(['B1']);
  const second = await openBooking(['B1']);
  await bookingService.confirmBooking(first.id);

  const res = await sendEvent('checkout.session.completed', { payment_status: 'paid', metadata: { bookingId: second.id } });
  assert.equal(res.status, 200);
  assert.equal(await statusOf(second.id), 'PAYMENT_PENDING');
});
