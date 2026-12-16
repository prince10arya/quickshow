import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await testDb.reset();
});
after(async () => {
  await testDb.stop();
  const { closeDb } = await import('../src/config/db.js');
  await closeDb();
});

const provider = {
  id: 'tt0001',
  title: 'The Test Movie',
  overview: 'A movie used by tests.',
  posterPath: 'https://img.example/poster.jpg',
  backdropPaths: ['https://img.example/b1.jpg', 'https://img.example/b2.jpg'],
  releaseDate: '2024-05-01',
  originalLanguage: 'en',
  tagline: null,
  voteAverage: 7.5,
  runtime: 121,
  casts: [{ fullName: 'Ada', primaryImage: 'https://img.example/ada.jpg' }],
  genres: ['Action', 'Drama'],
};

const makeService = async (fetchMovie = async () => provider) => {
  const { createShowsService } = await import('../src/modules/shows/shows.service.js');
  const { db } = await import('../src/config/db.js');
  const calls = { fetchMovie: 0 };
  const service = createShowsService({
    database: db,
    now: () => new Date('2026-12-15T00:00:00.000Z'),
    imdb: {
      fetchNowPlaying: async () => [],
      fetchMovie: async () => {
        calls.fetchMovie += 1;
        return fetchMovie();
      },
    },
  });
  return { service, calls };
};

const seedMovie = (id: string, title: string, genres: string[] = []) =>
  testDb.exec(`
    INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime)
    VALUES ('${id}', '${title}', 'o', 'p.jpg', '2024-01-02', 8.25, 100);
    ${genres
      .map(
        (name, i) => `
      INSERT INTO genres (id, name) SELECT COALESCE(MAX(id), 0) + 1, '${name}' FROM genres ON CONFLICT DO NOTHING;
      INSERT INTO movie_genres (movie_id, genre_id) SELECT '${id}', id FROM genres WHERE name = '${name}';`
      )
      .join('\n')}
  `);

const seedShow = (movieId: string, startsAt: string, price = 200) =>
  testDb.exec(`INSERT INTO shows (movie_id, starts_at, price) VALUES ('${movieId}', '${startsAt}', ${price})`);

test('addShow fetches an unknown movie, stores genres and links, and inserts one show per time', async () => {
  const { service, calls } = await makeService();
  const result = await service.addShow({
    movieId: 'tt0001',
    showPrice: 250,
    showsInput: [
      { date: '2026-12-20', time: ['10:00', '14:30'] },
      { date: '2026-12-21', time: ['18:00'] },
    ],
  });
  assert.equal(result.created, 3);
  assert.equal(calls.fetchMovie, 1);

  const { showsRepository } = await import('../src/modules/shows/shows.repository.js');
  const movie = await showsRepository.findMovieById('tt0001');
  assert.ok(movie);
  assert.equal(movie._id, 'tt0001');
  assert.equal(movie.title, 'The Test Movie');
  assert.deepEqual(movie.genres, ['Action', 'Drama']);
  assert.equal(movie.vote_average, 7.5);
  assert.equal(typeof movie.vote_average, 'number');
  assert.equal(movie.release_date, '2024-05-01');
  assert.deepEqual(movie.backdrop_path, provider.backdropPaths);
  assert.deepEqual(movie.casts, provider.casts);
  assert.equal(movie.original_language, 'en');
});

test('addShow rejects showtimes before the release date of a new movie and stores nothing', async () => {
  const { service } = await makeService(async () => ({ ...provider, releaseDate: '2027-01-10' }));
  await assert.rejects(
    () =>
      service.addShow({
        movieId: 'tt0001',
        showPrice: 100,
        showsInput: [
          { date: '2027-01-09', time: ['23:00'] },
          { date: '2027-01-10', time: ['10:00'] },
        ],
      }),
    (error: { code?: string }) => error.code === 'SHOW_BEFORE_RELEASE'
  );
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const counts = await db.execute<{ n: number }>(
    sql`SELECT (SELECT COUNT(*) FROM movies)::int + (SELECT COUNT(*) FROM shows)::int AS n`
  );
  assert.equal(counts.rows[0]?.n, 0);
});

test('addShow rejects showtimes before the release date of a stored movie but allows the release day', async () => {
  await testDb.exec(`
    INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime)
    VALUES ('tt0003', 'Upcoming', 'o', 'p.jpg', '2027-02-01', 8, 100)`);
  const { service } = await makeService();
  await assert.rejects(
    () => service.addShow({ movieId: 'tt0003', showPrice: 100, showsInput: [{ date: '2027-01-31', time: ['10:00'] }] }),
    (error: { code?: string }) => error.code === 'SHOW_BEFORE_RELEASE'
  );
  const result = await service.addShow({
    movieId: 'tt0003',
    showPrice: 100,
    showsInput: [{ date: '2027-02-01', time: ['10:00'] }],
  });
  assert.equal(result.created, 1);
});

test('addShow reuses a stored movie without calling the provider and does not duplicate genres', async () => {
  await seedMovie('tt0002', 'Stored', ['Comedy']);
  const { service, calls } = await makeService();
  await service.addShow({ movieId: 'tt0002', showPrice: 100, showsInput: [{ date: '2026-12-22', time: ['09:00'] }] });
  assert.equal(calls.fetchMovie, 0);

  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const counts = await db.execute<{ genres: number; shows: number }>(
    sql`SELECT (SELECT COUNT(*)::int FROM genres) AS genres, (SELECT COUNT(*)::int FROM shows) AS shows`
  );
  assert.deepEqual(counts.rows[0], { genres: 1, shows: 1 });
});

test('addShow reuses an existing genre row by name', async () => {
  await seedMovie('tt0002', 'Stored', ['Action']);
  const { service } = await makeService();
  await service.addShow({ movieId: 'tt0001', showPrice: 100, showsInput: [{ date: '2026-12-22', time: ['09:00'] }] });

  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const genres = await db.execute<{ id: number; name: string }>(sql`SELECT id, name FROM genres ORDER BY id`);
  assert.deepEqual(genres.rows, [
    { id: 1, name: 'Action' },
    { id: 2, name: 'Drama' },
  ]);
});

test('addShow is atomic: a failing show insert rolls back the new movie and genres', async () => {
  const { service } = await makeService();
  await assert.rejects(() =>
    service.addShow({ movieId: 'tt0001', showPrice: 1e15, showsInput: [{ date: '2026-12-20', time: ['10:00'] }] })
  );
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const counts = await db.execute<{ n: number }>(
    sql`SELECT (SELECT COUNT(*) FROM movies)::int + (SELECT COUNT(*) FROM genres)::int + (SELECT COUNT(*) FROM movie_genres)::int AS n`
  );
  assert.equal(counts.rows[0]?.n, 0);
});

test('getUpcomingMovies lists each movie once, soonest show first, skipping past shows', async () => {
  await seedMovie('m-late', 'Late', ['Drama']);
  await seedMovie('m-soon', 'Soon', ['Action']);
  await seedMovie('m-past', 'Past');
  await seedShow('m-late', '2026-12-30T10:00:00Z');
  await seedShow('m-late', '2026-12-31T10:00:00Z');
  await seedShow('m-soon', '2026-12-20T10:00:00Z');
  await seedShow('m-past', '2026-12-01T10:00:00Z');

  const { service } = await makeService();
  const movies = await service.getUpcomingMovies();
  assert.deepEqual(
    movies.map((m) => m._id),
    ['m-soon', 'm-late']
  );
  assert.deepEqual(movies[0]?.genres, ['Action']);
});

test('getMovieShows groups upcoming shows by UTC date and returns the movie', async () => {
  await seedMovie('m1', 'One');
  await seedShow('m1', '2026-12-20T10:00:00Z');
  await seedShow('m1', '2026-12-20T18:00:00Z');
  await seedShow('m1', '2026-12-21T10:00:00Z');
  await seedShow('m1', '2026-12-10T10:00:00Z');

  const { service } = await makeService();
  const { movie, dateTime } = await service.getMovieShows('m1');
  assert.equal(movie._id, 'm1');
  assert.deepEqual(Object.keys(dateTime), ['2026-12-20', '2026-12-21']);
  assert.equal(dateTime['2026-12-20']?.length, 2);
  assert.equal(dateTime['2026-12-20']?.[0]?.time, '2026-12-20T10:00:00.000Z');
  assert.match(dateTime['2026-12-20']?.[0]?.showId ?? '', /^[0-9a-f-]{36}$/);
});

test('getMovieShows throws 404 for an unknown movie', async () => {
  const { service } = await makeService();
  await assert.rejects(
    () => service.getMovieShows('nope'),
    (error: { statusCode?: number }) => error.statusCode === 404
  );
});

test('buildStartTimes builds instants and rejects invalid times with 400', async () => {
  const { buildStartTimes } = await import('../src/modules/shows/shows.service.js');
  const times = buildStartTimes([{ date: '2026-12-20', time: ['10:00', '11:30'] }]);
  assert.equal(times.length, 2);
  assert.ok(times.every((t) => t instanceof Date));
  assert.throws(
    () => buildStartTimes([{ date: '2026-12-20', time: ['25:99'] }]),
    (error: { statusCode?: number }) => error.statusCode === 400
  );
});

test('toNewMovie maps provider data and rejects incomplete movies with 502', async () => {
  const { toNewMovie } = await import('../src/modules/shows/imdb.client.js');
  const movie = toNewMovie({
    id: 'tt9',
    originalTitle: 'Orig',
    primaryTitle: null,
    description: null,
    primaryImage: 'p.jpg',
    thumbnails: [{ url: 'a.jpg' }, 'b.jpg'],
    genres: ['Action'],
    cast: Array.from({ length: 20 }, (_, i) => ({ fullName: `c${i}` })),
    runtimeMinutes: null,
    averageRating: 7.56,
    releaseDate: '2024-05-01T00:00:00Z',
    spokenLanguages: ['hi', 'en'],
  });
  assert.equal(movie.title, 'Orig');
  assert.equal(movie.overview, '');
  assert.equal(movie.releaseDate, '2024-05-01');
  assert.deepEqual(movie.backdropPaths, ['a.jpg', 'b.jpg']);
  assert.equal(movie.casts.length, 11);
  assert.equal(movie.runtime, 0);
  assert.equal(movie.voteAverage, 7.6);
  assert.equal(movie.originalLanguage, 'hi');

  assert.throws(
    () =>
      toNewMovie({
        id: 'x',
        originalTitle: 'T',
        primaryTitle: null,
        description: null,
        primaryImage: null,
        genres: null,
        cast: null,
        runtimeMinutes: null,
        averageRating: null,
        releaseDate: null,
      }),
    (error: { statusCode?: number }) => error.statusCode === 502
  );
});

test('addShow schema accepts the client payload and rejects bad input', async () => {
  const { addShowSchemas } = await import('../src/modules/shows/shows.schema.js');
  const ok = addShowSchemas.body.safeParse({
    movieId: ' tt1 ',
    showPrice: '250',
    showsInput: [{ date: '2026-12-20', time: ['10:00'] }],
  });
  assert.ok(ok.success);
  assert.equal(ok.data.movieId, 'tt1');
  assert.equal(ok.data.showPrice, 250);

  const bad = [
    { movieId: '', showPrice: 5, showsInput: [{ date: '2026-12-20', time: ['10:00'] }] },
    { movieId: 'a', showPrice: 0, showsInput: [{ date: '2026-12-20', time: ['10:00'] }] },
    { movieId: 'a', showPrice: 5, showsInput: [] },
    { movieId: 'a', showPrice: 5, showsInput: [{ date: '20-12-2026', time: ['10:00'] }] },
    { movieId: 'a', showPrice: 5, showsInput: [{ date: '2026-12-20', time: [] }] },
  ];
  for (const payload of bad) assert.equal(addShowSchemas.body.safeParse(payload).success, false);
});
