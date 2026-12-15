import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await testDb.reset();
  await testDb.exec(`
    INSERT INTO users (id, name, email, password_hash) VALUES
      ('11111111-1111-1111-1111-111111111111', 'Ada', 'ada@example.com', 'x'),
      ('22222222-2222-2222-2222-222222222222', 'Bob', 'bob@example.com', 'x');
    INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime, casts)
      VALUES ('m1', 'Movie One', 'o1', 'p1.jpg', '2024-01-02', 8.5, 100, '[{"fullName":"Cast"}]'),
             ('m2', 'Movie Two', 'o2', 'p2.jpg', '2024-03-04', 6, 90, '[]');
    INSERT INTO genres (id, name) VALUES (1, 'Action'), (2, 'Drama');
    INSERT INTO movie_genres (movie_id, genre_id) VALUES ('m1', 1), ('m1', 2);
    INSERT INTO shows (id, movie_id, starts_at, price) VALUES
      ('aaaaaaaa-0000-0000-0000-000000000001', 'm1', '2026-12-01T10:00:00Z', 150.5),
      ('aaaaaaaa-0000-0000-0000-000000000002', 'm2', '2026-12-30T10:00:00Z', 200);
  `);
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

const seedBooking = (id: string, userId: string, showId: string, status: string, createdAt: string, seats = "'{A1,A2}'") =>
  testDb.exec(`
    INSERT INTO bookings (id, user_id, show_id, seat_ids, amount, status, payment_link, created_at)
    VALUES ('${id}', '${userId}', '${showId}', ${seats}, 301.00, '${status}', ${status === 'CONFIRMED' ? 'NULL' : "'/payment/x'"}, '${createdAt}')
  `);

const makeService = async () => {
  const { createUsersService } = await import('../src/modules/users/users.service.js');
  const { db } = await import('../src/config/db.js');
  return createUsersService({ database: db, now: () => new Date('2026-12-15T00:00:00.000Z') });
};

const B1 = 'bbbbbbbb-0000-0000-0000-000000000001';
const B2 = 'bbbbbbbb-0000-0000-0000-000000000002';
const B3 = 'bbbbbbbb-0000-0000-0000-000000000003';
const B4 = 'bbbbbbbb-0000-0000-0000-000000000004';

test('getBookings returns only the caller bookings, newest first, in the legacy shape', async () => {
  await seedBooking(B1, ADA, PAST_SHOW, 'CONFIRMED', '2026-11-01T10:00:00Z');
  await seedBooking(B2, ADA, FUTURE_SHOW, 'PAYMENT_PENDING', '2026-12-10T10:00:00Z');
  await seedBooking(B3, BOB, FUTURE_SHOW, 'CONFIRMED', '2026-12-11T10:00:00Z');

  const service = await makeService();
  const bookings = await service.getBookings(ADA);
  assert.deepEqual(
    bookings.map((b) => b._id),
    [B2, B1]
  );

  const confirmed = bookings[1];
  assert.ok(confirmed);
  assert.equal(confirmed.user, ADA);
  assert.equal(confirmed.amount, 301);
  assert.equal(typeof confirmed.amount, 'number');
  assert.deepEqual(confirmed.bookedSeates, ['A1', 'A2']);
  assert.equal(confirmed.isPaid, true);
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.equal(confirmed.paymentLink, null);
  assert.equal(confirmed.show._id, PAST_SHOW);
  assert.equal(confirmed.show.showDateTime, '2026-12-01T10:00:00.000Z');
  assert.equal(confirmed.show.showPrice, 150.5);
  assert.equal(confirmed.show.movie._id, 'm1');
  assert.equal(confirmed.show.movie.poster_path, 'p1.jpg');
  assert.equal(confirmed.show.movie.vote_average, 8.5);
  assert.equal(confirmed.show.movie.runtime, 100);
  assert.deepEqual(confirmed.show.movie.genres, ['Action', 'Drama']);
  assert.deepEqual(confirmed.show.movie.casts, [{ fullName: 'Cast' }]);
  assert.match(confirmed.createdAt, /^2026-11-01T10:00:00/);

  const pending = bookings[0];
  assert.equal(pending?.isPaid, false);
  assert.equal(pending?.paymentLink, '/payment/x');
});

test('getHistory returns only CONFIRMED bookings whose show already started', async () => {
  await seedBooking(B1, ADA, PAST_SHOW, 'CONFIRMED', '2026-11-01T10:00:00Z');
  await seedBooking(B2, ADA, PAST_SHOW, 'PAYMENT_PENDING', '2026-11-02T10:00:00Z');
  await seedBooking(B3, ADA, FUTURE_SHOW, 'CONFIRMED', '2026-11-03T10:00:00Z');
  await seedBooking(B4, BOB, PAST_SHOW, 'CONFIRMED', '2026-11-04T10:00:00Z');

  const service = await makeService();
  const history = await service.getHistory(ADA);
  assert.deepEqual(
    history.map((b) => b._id),
    [B1]
  );
});

test('toggleFavourite adds then removes a favourite, and getFavourites lists the movies', async () => {
  const service = await makeService();

  assert.deepEqual(await service.toggleFavourite(ADA, 'm1'), { favourited: true });
  assert.deepEqual(await service.toggleFavourite(ADA, 'm2'), { favourited: true });
  assert.deepEqual(await service.toggleFavourite(BOB, 'm2'), { favourited: true });

  const favourites = await service.getFavourites(ADA);
  assert.deepEqual(favourites.map((m) => m._id).sort(), ['m1', 'm2']);
  const first = favourites.find((m) => m._id === 'm1');
  assert.equal(first?.title, 'Movie One');
  assert.deepEqual(first?.genres, ['Action', 'Drama']);
  assert.equal(first?.vote_average, 8.5);

  assert.deepEqual(await service.toggleFavourite(ADA, 'm1'), { favourited: false });
  assert.deepEqual(
    (await service.getFavourites(ADA)).map((m) => m._id),
    ['m2']
  );
  assert.deepEqual(
    (await service.getFavourites(BOB)).map((m) => m._id),
    ['m2']
  );
});

test('toggleFavourite and getFavourites return 404 for an unknown user, toggle also for an unknown movie', async () => {
  const service = await makeService();
  const notFound = (error: { statusCode?: number }) => error.statusCode === 404;
  await assert.rejects(() => service.toggleFavourite('33333333-3333-3333-3333-333333333333', 'm1'), notFound);
  await assert.rejects(() => service.getFavourites('33333333-3333-3333-3333-333333333333'), notFound);
  await assert.rejects(() => service.toggleFavourite(ADA, 'missing-movie'), notFound);
});

test('update-favourite schema requires a non-empty movieId and trims it', async () => {
  const { updateFavouriteSchemas } = await import('../src/modules/users/users.schema.js');
  const ok = updateFavouriteSchemas.body.safeParse({ movieId: '  m1 ' });
  assert.ok(ok.success);
  assert.equal(ok.data.movieId, 'm1');
  assert.equal(updateFavouriteSchemas.body.safeParse({ movieId: '   ' }).success, false);
  assert.equal(updateFavouriteSchemas.body.safeParse({}).success, false);
});
