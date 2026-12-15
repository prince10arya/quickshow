import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { SHOW_1, USER_A, seedCatalog } from './helpers/booking-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

process.env.DUMMY_PAYMENT = 'true';
process.env.CLIENT_URL = 'http://client.test';
const testDb: TestDb = await startTestDb();
const { default: express } = await import('express');
const { default: cookieParser } = await import('cookie-parser');
const { bookingsRouter } = await import('../src/modules/bookings/bookings.routes.js');
const { reservationsRouter } = await import('../src/modules/reservations/reservations.routes.js');
const { globalErrorHandler } = await import('../src/middlewares/error.middleware.js');
const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
const { seatHoldStore } = await import('../src/modules/inventory/seat-hold-store.js');

let server: Server;
let base = '';
let auth: Record<string, string> = {};

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/reservations', reservationsRouter);
  app.use(globalErrorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
beforeEach(async () => {
  await testDb.reset();
  await seedCatalog(testDb);
  const session = await sessionsService.create(USER_A);
  auth = { Cookie: `qs_session=${session.token}`, 'Content-Type': 'application/json' };
  seatHoldStore.clear();
});
after(async () => {
  server.close();
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

test('POST /api/bookings/create requires auth and validates the body', async () => {
  const noAuth = await fetch(`${base}/api/bookings/create`, { method: 'POST' });
  assert.equal(noAuth.status, 401);

  for (const body of [
    { showId: 'not-a-uuid', selectedSeats: ['A1'] },
    { showId: SHOW_1, selectedSeats: [] },
    { showId: SHOW_1, selectedSeats: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'] },
    { showId: SHOW_1, selectedSeats: ['K1'] },
    { showId: SHOW_1, selectedSeats: ['A10'] },
  ]) {
    const res = await fetch(`${base}/api/bookings/create`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(((await res.json()) as { success: boolean }).success, false);
  }
});

test('POST /api/bookings/create returns { success, bookingId, url, dummy } and replays on the same Idempotency-Key', async () => {
  const request = () =>
    fetch(`${base}/api/bookings/create`, {
      method: 'POST',
      headers: { ...auth, 'Idempotency-Key': 'key-1' },
      body: JSON.stringify({ showId: SHOW_1, selectedSeats: ['A1', 'A2'] }),
    });

  const first = await request();
  const firstBody = (await first.json()) as { success: boolean; bookingId: string; url: string; dummy: boolean };
  assert.equal(first.status, 200);
  assert.equal(firstBody.success, true);
  assert.equal(firstBody.dummy, true);
  assert.equal(firstBody.url, `http://client.test/payment/${firstBody.bookingId}`);

  const replay = await request();
  assert.equal(replay.headers.get('x-cache-lookup'), 'HIT-IDEMPOTENT');
  assert.deepEqual(await replay.json(), firstBody);
});

test('GET /api/bookings/seats/:showId lists occupied seats; GET /confirm-dummy/:id confirms and redirects', async () => {
  const created = await fetch(`${base}/api/bookings/create`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ showId: SHOW_1, selectedSeats: ['B1'] }),
  });
  const { bookingId } = (await created.json()) as { bookingId: string };

  const seats = await fetch(`${base}/api/bookings/seats/${SHOW_1}`);
  assert.deepEqual(await seats.json(), { success: true, occupiedSeats: ['B1'] });

  const confirm = await fetch(`${base}/api/bookings/confirm-dummy/${bookingId}`, { redirect: 'manual' });
  assert.equal(confirm.status, 302);
  assert.equal(confirm.headers.get('location'), 'http://client.test/my-bookings');

  const bad = await fetch(`${base}/api/bookings/seats/not-a-uuid`);
  assert.equal(bad.status, 400);
});

test('reservation routes: hold, get, cancel', async () => {
  const hold = await fetch(`${base}/api/reservations/hold`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ showId: SHOW_1, seatIds: ['C1', 'C2'] }),
  });
  assert.equal(hold.status, 201);
  const held = (await hold.json()) as { success: boolean; reservationId: string; status: string; amount: number; seatIds: string[] };
  assert.equal(held.status, 'HELD');
  assert.equal(held.amount, 500);
  assert.deepEqual(held.seatIds, ['C1', 'C2']);

  const got = await fetch(`${base}/api/reservations/${held.reservationId}`, { headers: auth });
  const gotBody = (await got.json()) as { reservation: { _id: string; show: { _id: string } } };
  assert.equal(gotBody.reservation._id, held.reservationId);
  assert.equal(gotBody.reservation.show._id, SHOW_1);

  const cancel = await fetch(`${base}/api/reservations/${held.reservationId}/cancel`, { method: 'POST', headers: auth });
  assert.equal(cancel.status, 200);
  assert.equal(seatHoldStore.isSeatHeld(SHOW_1, 'C1'), false);
});
