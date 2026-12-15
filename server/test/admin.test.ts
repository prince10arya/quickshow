import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
after(async () => {
  await testDb.stop();
  const { closeDb } = await import('../src/config/db.js');
  await closeDb();
});

const ADA = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const PAST_SHOW = 'aaaaaaaa-0000-0000-0000-000000000001';
const FUTURE_SHOW = 'aaaaaaaa-0000-0000-0000-000000000002';
const B1 = 'bbbbbbbb-0000-0000-0000-000000000001';
const B2 = 'bbbbbbbb-0000-0000-0000-000000000002';
const B3 = 'bbbbbbbb-0000-0000-0000-000000000003';

beforeEach(async () => {
  await testDb.reset();
  await testDb.exec(`
    INSERT INTO users (id, name, email, password_hash, role) VALUES
      ('${ADA}', 'Ada', 'ada@example.com', 'secret-hash', 'admin'),
      ('${BOB}', 'Bob', 'bob@example.com', 'secret-hash', 'user');
    INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime, casts)
      VALUES ('m1', 'Movie One', 'o1', 'p1.jpg', '2024-01-02', 8.5, 100, '[]'),
             ('m2', 'Movie Two', 'o2', 'p2.jpg', '2024-03-04', 6, 90, '[]');
    INSERT INTO genres (id, name) VALUES (1, 'Action');
    INSERT INTO movie_genres (movie_id, genre_id) VALUES ('m1', 1);
    INSERT INTO shows (id, movie_id, starts_at, price) VALUES
      ('${PAST_SHOW}', 'm1', '2026-12-01T10:00:00Z', 100),
      ('${FUTURE_SHOW}', 'm2', '2026-12-30T10:00:00Z', 200.5);
    INSERT INTO bookings (id, user_id, show_id, seat_ids, amount, status, created_at) VALUES
      ('${B1}', '${ADA}', '${PAST_SHOW}', '{A1,A2}', 200.25, 'CONFIRMED', '2026-11-01T10:00:00Z'),
      ('${B2}', '${BOB}', '${FUTURE_SHOW}', '{B1}', 200.50, 'CONFIRMED', '2026-12-10T10:00:00Z'),
      ('${B3}', '${BOB}', '${FUTURE_SHOW}', '{B2}', 999, 'PAYMENT_PENDING', '2026-12-11T10:00:00Z');
    INSERT INTO show_seats (show_id, seat_id, booking_id, user_id) VALUES
      ('${FUTURE_SHOW}', 'B1', '${B2}', '${BOB}');
  `);
});

const makeService = async () => {
  const { createAdminService } = await import('../src/modules/admin/admin.service.js');
  return createAdminService({ now: () => new Date('2026-12-15T00:00:00.000Z') });
};

test('dashboard counts only CONFIRMED bookings, sums revenue, lists upcoming shows and users', async () => {
  const service = await makeService();
  const data = await service.getDashboard();

  assert.equal(data.totalBooking, 2);
  assert.equal(data.totalRevenue, 400.75);
  assert.equal(data.totalUser, 2);
  assert.equal(data.activeShows.length, 1);

  const show = data.activeShows[0];
  assert.ok(show);
  assert.equal(show._id, FUTURE_SHOW);
  assert.equal(show.showPrice, 200.5);
  assert.equal(show.showDateTime, '2026-12-30T10:00:00.000Z');
  assert.equal(show.movie.title, 'Movie Two');
  assert.equal(show.movie.poster_path, 'p2.jpg');
  assert.equal(show.movie.vote_average, 6);
});

test('dashboard is all zeros on an empty database', async () => {
  await testDb.reset();
  const service = await makeService();
  assert.deepEqual(await service.getDashboard(), { totalBooking: 0, totalRevenue: 0, activeShows: [], totalUser: 0 });
});

test('getUpcomingShows returns the populated shows soonest first with the seats already sold', async () => {
  await testDb.exec(`
    INSERT INTO shows (id, movie_id, starts_at, price)
    VALUES ('aaaaaaaa-0000-0000-0000-000000000003', 'm1', '2026-12-20T10:00:00Z', 50)
  `);
  const service = await makeService();
  const shows = await service.getUpcomingShows();
  assert.deepEqual(
    shows.map((s) => s.movie._id),
    ['m1', 'm2']
  );
  assert.deepEqual(shows[0]?.occupiedSeats, {});
  assert.deepEqual(shows[1]?.occupiedSeats, { B1: BOB });
  assert.deepEqual(shows[0]?.movie.genres, ['Action']);
});

test('getAllBookings returns every booking newest first with user, show and movie populated', async () => {
  const service = await makeService();
  const bookings = await service.getAllBookings();

  assert.deepEqual(
    bookings.map((b) => b._id),
    [B3, B2, B1]
  );

  const first = bookings[2];
  assert.ok(first);
  assert.deepEqual(first.user, { _id: ADA, name: 'Ada', email: 'ada@example.com', image: '', role: 'admin' });
  assert.ok(!('passwordHash' in first.user) && !('password_hash' in first.user));
  assert.equal(first.show.movie.title, 'Movie One');
  assert.equal(first.show.showDateTime, '2026-12-01T10:00:00.000Z');
  assert.equal(first.amount, 200.25);
  assert.deepEqual(first.bookedSeates, ['A1', 'A2']);
  assert.deepEqual(first.bookedSeats, ['A1', 'A2']);
  assert.equal(first.isPaid, true);
  assert.equal(bookings[0]?.isPaid, false);
});

test('admin routes: is-admin handler answers success and the router exposes the four endpoints', async () => {
  const { adminController } = await import('../src/modules/admin/admin.controller.js');
  const { adminRouter } = await import('../src/modules/admin/admin.routes.js');

  let body: unknown;
  adminController.isAdmin({} as never, { json: (value: unknown) => (body = value) } as never);
  assert.deepEqual(body, { success: true, isAdmin: true });

  const paths = (adminRouter.stack as { route?: { path: string } }[]).flatMap((layer) =>
    layer.route ? [layer.route.path] : []
  );
  assert.deepEqual(paths, ['/is-admin', '/dashboard', '/all-shows', '/all-bookings']);
});
