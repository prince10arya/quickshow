import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb, type TestDb } from './helpers/test-db.js';
import {
  GENRES,
  OTHER_SHOW_ID,
  PAST_SHOW_ID,
  SHOW_ID,
  hoursFromNow,
  occupySeats,
  seedCatalog,
  seedShow,
} from './helpers/seed.js';

type Payload = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- test-only JSON inspection

let testDb: TestDb;
let tools: typeof import('../src/tools/index.js');

/** Calls a tool through its registered MCP definition and returns the parsed text block. */
const callTool = async (name: string, args: Record<string, unknown>): Promise<Payload> => {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

  const server = new McpServer({ name: 'test', version: '0.0.0' });
  tools.registerAllTools(server);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text: string }[];
    assert.equal(content.length, 1);
    assert.equal(content[0]?.type, 'text');
    const parsed = JSON.parse(content[0]?.text ?? '{}') as Payload;
    assert.deepEqual(result.structuredContent, parsed);
    return parsed;
  } finally {
    await client.close();
    await server.close();
  }
};

before(async () => {
  testDb = await startTestDb();
  tools = await import('../src/tools/index.js');
});

after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

beforeEach(async () => {
  await testDb.reset();
  await seedCatalog(testDb, [
    { id: 'tt100', title: 'Interstellar', rating: 8.7, genres: ['Science Fiction'] },
    { id: 'tt200', title: 'Mad Max 100%', rating: 8.1, genres: ['Action', 'Science Fiction'] },
    { id: 'tt300', title: 'The Hangover', rating: 7.7, genres: ['Comedy'] },
  ]);
  await seedShow(testDb, { id: SHOW_ID, movieId: 'tt100', startsAt: hoursFromNow(30), price: 250.5 });
  await seedShow(testDb, { id: OTHER_SHOW_ID, movieId: 'tt200', startsAt: hoursFromNow(50), price: 180 });
  await seedShow(testDb, { id: PAST_SHOW_ID, movieId: 'tt300', startsAt: hoursFromNow(-5), price: 100 });
});

test('registers the eight tools with their original names', () => {
  assert.deepEqual(
    tools.ALL_TOOL_DEFINITIONS.map((tool) => tool.name),
    [
      'list_all_movies',
      'list_movies_by_genre',
      'get_movie_details',
      'search_upcoming_shows',
      'check_show_availability',
      'suggest_contiguous_seats',
      'prepare_booking_summary',
      'get_my_bookings',
    ]
  );
});

describe('list_all_movies', () => {
  test('lists movies with upcoming shows in widget shape', async () => {
    const out = await callTool('list_all_movies', {});
    assert.equal(out.success, true);
    assert.equal(out.count, 2);
    const titles = (out.movies as Payload[]).map((m) => m.title).sort();
    assert.deepEqual(titles, ['Interstellar', 'Mad Max 100%']);

    const interstellar = (out.movies as Payload[]).find((m) => m.id === 'tt100');
    assert.ok(interstellar);
    assert.deepEqual(Object.keys(interstellar).sort(), ['genres', 'id', 'overview', 'poster', 'rating', 'runtime', 'title']);
    assert.deepEqual(interstellar.genres, ['Science Fiction']);
    assert.equal(interstellar.rating, 8.7);
    assert.equal(interstellar.runtime, '120 mins');
    assert.equal(interstellar.poster, 'https://img/tt100.jpg');
    assert.ok(interstellar.overview.endsWith('...'));
    assert.ok(interstellar.overview.length <= 163);
  });

  test('falls back to top-rated movies when nothing is scheduled', async () => {
    await testDb.exec('DELETE FROM shows');
    const out = await callTool('list_all_movies', {});
    assert.equal(out.count, 3);
    assert.equal(out.movies[0].title, 'Interstellar');
  });
});

describe('list_movies_by_genre', () => {
  test('matches genre names case-insensitively via the join table', async () => {
    const out = await callTool('list_movies_by_genre', { genre: ' science ' });
    assert.equal(out.success, true);
    assert.equal(out.genre, 'science');
    assert.equal(out.count, 2);
    assert.deepEqual(
      out.movies.map((m: Payload) => m.title),
      ['Interstellar', 'Mad Max 100%']
    );
    assert.deepEqual(out.movies[1].genres, ['Action', 'Science Fiction']);
    assert.match(out.message, /Found 2 science movies/);
  });

  test('reports an empty result and rejects a blank genre', async () => {
    const none = await callTool('list_movies_by_genre', { genre: 'Western' });
    assert.equal(none.success, true);
    assert.equal(none.count, 0);
    assert.deepEqual(none.movies, []);

    const blank = await callTool('list_movies_by_genre', { genre: '   ' });
    assert.equal(blank.success, false);
    assert.deepEqual(blank.movies, []);
  });

  test('treats LIKE wildcards literally', async () => {
    const out = await callTool('list_movies_by_genre', { genre: '%' });
    assert.equal(out.count, 0);
    assert.ok(Object.keys(GENRES).length > 0);
  });
});

describe('get_movie_details', () => {
  test('finds by id', async () => {
    const out = await callTool('get_movie_details', { movieId: 'tt100' });
    assert.equal(out.success, true);
    assert.deepEqual(out.movie, {
      id: 'tt100',
      title: 'Interstellar',
      overview: out.movie.overview,
      tagline: 'A tagline',
      poster: 'https://img/tt100.jpg',
      backdrop: 'https://img/b1.jpg',
      genres: ['Science Fiction'],
      rating: 8.7,
      runtime: '120 minutes',
      releaseDate: '2024-05-17',
      casts: ['Cast One', 'Cast Two', 'Cast Three'],
    });
  });

  test('finds by partial title, escaping wildcards, and reports misses', async () => {
    const byTitle = await callTool('get_movie_details', { title: 'hangover' });
    assert.equal(byTitle.movie.id, 'tt300');

    const literal = await callTool('get_movie_details', { title: 'max 100%' });
    assert.equal(literal.movie.id, 'tt200');

    const wildcard = await callTool('get_movie_details', { title: '%%' });
    assert.equal(wildcard.success, false);
    assert.equal(wildcard.message, 'Movie "%%" not found in QuickShow catalog.');

    const missing = await callTool('get_movie_details', { movieId: 'nope' });
    assert.equal(missing.success, false);
  });
});

describe('search_upcoming_shows', () => {
  test('returns upcoming shows with price, availability and ISO start', async () => {
    await occupySeats(testDb, SHOW_ID, ['A1', 'A2', 'B5']);
    const out = await callTool('search_upcoming_shows', { query: 'interstellar' });
    assert.equal(out.success, true);
    assert.equal(out.count, 1);
    const [show] = out.shows as Payload[];
    assert.ok(show);
    assert.deepEqual(Object.keys(show).sort(), [
      'availableSeats', 'date', 'dateLabel', 'genres', 'isHouseFull', 'movieId', 'poster',
      'price', 'rating', 'runtime', 'showId', 'startsAt', 'time', 'title',
    ]);
    assert.equal(show.showId, SHOW_ID);
    assert.equal(show.movieId, 'tt100');
    assert.equal(show.price, 250.5);
    assert.equal(typeof show.price, 'number');
    assert.equal(show.availableSeats, 87);
    assert.equal(show.isHouseFull, false);
    assert.equal(show.runtime, '120m');
    assert.deepEqual(show.genres, ['Science Fiction']);
    assert.match(show.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Math.abs(new Date(show.startsAt).getTime() - Date.now() - 30 * 3_600_000) < 60_000);
  });

  test('excludes past shows and orders by start time', async () => {
    const out = await callTool('search_upcoming_shows', { query: '' });
    assert.deepEqual(
      out.shows.map((s: Payload) => s.showId),
      [SHOW_ID, OTHER_SHOW_ID]
    );
  });

  test('filters by date in the chat time zone and ignores a malformed date', async () => {
    const all = await callTool('search_upcoming_shows', { query: 'interstellar' });
    const show = (all.shows as Payload[])[0] as Payload;

    const same = await callTool('search_upcoming_shows', { query: 'interstellar', date: show.date });
    assert.equal(same.count, 1);

    const other = await callTool('search_upcoming_shows', { query: 'interstellar', date: '2001-01-01' });
    assert.equal(other.count, 0);
    assert.deepEqual(other.shows, []);

    const malformed = await callTool('search_upcoming_shows', { query: 'interstellar', date: 'tomorrow' });
    assert.equal(malformed.count, 1);
  });

  test('reports when no movie matches', async () => {
    const out = await callTool('search_upcoming_shows', { query: 'zzz' });
    assert.equal(out.success, false);
    assert.equal(out.message, 'No movies found matching "zzz".');
    assert.deepEqual(out.shows, []);
  });

  test('flags a sold-out show', async () => {
    const rows = 'ABCDEFGHIJ'.split('').flatMap((row) => Array.from({ length: 9 }, (_, i) => `${row}${i + 1}`));
    await occupySeats(testDb, SHOW_ID, rows);
    const out = await callTool('search_upcoming_shows', { query: 'interstellar' });
    assert.equal(out.shows[0].availableSeats, 0);
    assert.equal(out.shows[0].isHouseFull, true);
  });
});

describe('check_show_availability', () => {
  test('returns the show with seat stats', async () => {
    await occupySeats(testDb, SHOW_ID, ['C1', 'C2']);
    const out = await callTool('check_show_availability', { showId: SHOW_ID });
    assert.equal(out.success, true);
    assert.deepEqual(out.show, {
      showId: SHOW_ID,
      movieTitle: 'Interstellar',
      startsAt: out.show.startsAt,
      date: out.show.date,
      time: out.show.time,
      price: 250.5,
      totalSeats: 90,
      occupiedCount: 2,
      availableCount: 88,
      isHouseFull: false,
    });
  });

  test('rejects invalid, unknown and past shows', async () => {
    assert.equal((await callTool('check_show_availability', { showId: 'not-a-uuid' })).message, 'Invalid show ID provided.');
    const unknown = await callTool('check_show_availability', { showId: '00000000-0000-4000-8000-00000000ffff' });
    assert.equal(unknown.success, false);
    const past = await callTool('check_show_availability', { showId: PAST_SHOW_ID });
    assert.equal(past.success, false);
    assert.match(past.message, /no longer available/);
  });
});

describe('suggest_contiguous_seats', () => {
  test('suggests the first contiguous block and reports occupied seats', async () => {
    await occupySeats(testDb, SHOW_ID, ['A2']);
    const out = await callTool('suggest_contiguous_seats', { showId: SHOW_ID, ticketCount: 3 });
    assert.equal(out.success, true);
    assert.deepEqual(out.seats, ['A3', 'A4', 'A5']);
    assert.equal(out.ticketCount, 3);
    assert.equal(out.showId, SHOW_ID);
    assert.equal(out.movieTitle, 'Interstellar');
    assert.equal(out.pricePerTicket, 250.5);
    assert.equal(out.totalAmount, 751.5);
    assert.deepEqual(out.occupiedSeats, ['A2']);
    assert.match(out.message, /A3, A4, A5/);
    assert.ok(out.date && out.time);
  });

  test('fails with the same shape when no block of that size is free', async () => {
    const everyOtherSeat = 'ABCDEFGHIJ'.split('').flatMap((row) => ['2', '4', '6', '8'].map((n) => `${row}${n}`));
    await occupySeats(testDb, SHOW_ID, everyOtherSeat);
    const out = await callTool('suggest_contiguous_seats', { showId: SHOW_ID, ticketCount: 2 });
    assert.equal(out.success, false);
    assert.deepEqual(out.seats, []);
    assert.equal(out.totalAmount, 501);
    assert.equal(out.occupiedSeats.length, 40);
    assert.match(out.message, /No contiguous 2 seats/);
  });

  test('handles bad input', async () => {
    const bad = await callTool('suggest_contiguous_seats', { showId: 'abc', ticketCount: 2 });
    assert.deepEqual(bad, { success: false, seats: [], message: 'That show is not available.' });
    const past = await callTool('suggest_contiguous_seats', { showId: PAST_SHOW_ID, ticketCount: 2 });
    assert.equal(past.message, 'That show is no longer available.');
  });
});

describe('soft preferences (optional, system-supplied inputs)', () => {
  test('suggest_contiguous_seats ranks by row band but only ever returns free, adjacent seats', async () => {
    await occupySeats(testDb, SHOW_ID, ['H4', 'H5', 'H6']);
    const out = await callTool('suggest_contiguous_seats', { showId: SHOW_ID, ticketCount: 2, preferredPosition: 'back' });
    assert.equal(out.success, true);
    assert.ok(['H', 'I', 'J'].includes(out.seats[0]?.[0])); // back band, nearest the centre that is still free
    assert.ok(out.seats.every((seat: string) => !['H4', 'H5', 'H6'].includes(seat)));
    assert.equal(out.seats.length, 2);
    assert.equal(out.alternatives.length, 2);
    assert.deepEqual(out.unmetPreferences, []);
    for (const group of [out.seats, ...out.alternatives] as string[][]) {
      assert.ok(group.every((seat) => !(out.occupiedSeats as string[]).includes(seat)));
    }
  });

  test('says so when the preferred band cannot be given, and still returns valid seats', async () => {
    const back = ['H', 'I', 'J'].flatMap((row) => Array.from({ length: 9 }, (_, i) => `${row}${i + 1}`));
    await occupySeats(testDb, SHOW_ID, back);
    const out = await callTool('suggest_contiguous_seats', { showId: SHOW_ID, ticketCount: 2, preferredPosition: 'back' });
    assert.equal(out.success, true);
    assert.notEqual(out.seats[0]?.[0], 'H');
    assert.deepEqual(out.unmetPreferences, ['back-row seats are not available together']);
    assert.match(out.message, /but back-row seats are not available together/);
  });

  test('without preferences the answer is exactly the old one (no extra keys)', async () => {
    const out = await callTool('suggest_contiguous_seats', { showId: SHOW_ID, ticketCount: 3 });
    assert.deepEqual(out.seats, ['A1', 'A2', 'A3']);
    assert.equal('alternatives' in out, false);
    assert.equal('unmetPreferences' in out, false);
  });

  test('list_all_movies lists liked genres first and hides nothing', async () => {
    const out = await callTool('list_all_movies', { preferredGenres: ['Action'] });
    assert.equal(out.count, 2);
    assert.equal(out.movies[0].id, 'tt200');
  });

  test('search_upcoming_shows lists the preferred part of the day first and drops no show', async () => {
    const plain = await callTool('search_upcoming_shows', { query: '' });
    const ranked = await callTool('search_upcoming_shows', { query: '', preferredTime: 'night' });
    assert.deepEqual(ranked.shows.map((s: Payload) => s.showId).sort(), plain.shows.map((s: Payload) => s.showId).sort());
    assert.equal(ranked.count, plain.count);
  });
});

describe('prepare_booking_summary', () => {
  test('builds a verified summary for explicit free seats (sorted)', async () => {
    const out = await callTool('prepare_booking_summary', { showId: SHOW_ID, ticketCount: 2, seats: ['D4', 'D3'] });
    assert.equal(out.success, true);
    assert.equal(out.message, 'Booking summary prepared successfully.');
    assert.deepEqual(out.bookingSummary, {
      venue: 'QuickShow',
      movie: { id: 'tt100', title: 'Interstellar', poster: 'https://img/tt100.jpg' },
      show: { id: SHOW_ID, startsAt: out.bookingSummary.show.startsAt, date: out.bookingSummary.show.date, time: out.bookingSummary.show.time },
      ticketCount: 2,
      seats: ['D3', 'D4'],
      pricePerTicket: 250.5,
      amount: 501,
    });
  });

  test('falls back to suggested seats when the chosen ones are taken, malformed or duplicated', async () => {
    await occupySeats(testDb, SHOW_ID, ['A1']);
    const taken = await callTool('prepare_booking_summary', { showId: SHOW_ID, ticketCount: 2, seats: ['A1', 'A2'] });
    assert.deepEqual(taken.bookingSummary.seats, ['A2', 'A3']);

    const malformed = await callTool('prepare_booking_summary', { showId: SHOW_ID, ticketCount: 1, seats: ['Z9'] });
    assert.deepEqual(malformed.bookingSummary.seats, ['A2']);

    const duplicated = await callTool('prepare_booking_summary', { showId: SHOW_ID, ticketCount: 2, seats: ['D1', 'D1'] });
    assert.deepEqual(duplicated.bookingSummary.seats, ['A2', 'A3']);

    const none = await callTool('prepare_booking_summary', { showId: SHOW_ID, ticketCount: 3 });
    assert.deepEqual(none.bookingSummary.seats, ['A2', 'A3', 'A4']);
  });

  test('fails for unknown, past or invalid shows', async () => {
    for (const showId of [PAST_SHOW_ID, 'nope', '00000000-0000-4000-8000-00000000ffff']) {
      const out = await callTool('prepare_booking_summary', { showId, ticketCount: 1 });
      assert.equal(out.success, false);
      assert.equal(out.bookingSummary, undefined);
      assert.match(out.message, /Could not create booking summary/);
    }
  });

  test('rejects out-of-range ticket counts at the schema level', async () => {
    const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const server = new McpServer({ name: 'test', version: '0.0.0' });
    tools.registerAllTools(server);
    const client = new Client({ name: 'c', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(b), client.connect(a)]);
    const result = await client.callTool({ name: 'prepare_booking_summary', arguments: { showId: SHOW_ID, ticketCount: 6 } }).catch((e: unknown) => e);
    const failed = result instanceof Error || (result as { isError?: boolean }).isError === true;
    assert.equal(failed, true);
    await client.close();
    await server.close();
  });
});

describe('get_my_bookings', () => {
  const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
  const id = (n: number) => `00000000-0000-4000-8000-0000000000c${n}`;

  const book = (n: number, { user = '00000000-0000-4000-8000-000000000001', show, seats, status, expiresInHours }: {
    user?: string; show: string; seats: string[]; status: string; expiresInHours?: number;
  }) =>
    testDb.exec(`
      INSERT INTO bookings (id, user_id, show_id, seat_ids, amount, status, expires_at)
      VALUES ('${id(n)}', '${user}', '${show}', ARRAY[${seats.map((seat) => `'${seat}'`).join(',')}], ${seats.length * 100}, '${status}',
        ${expiresInHours === undefined ? 'NULL' : `now() + interval '${expiresInHours} hours'`});`);

  beforeEach(async () => {
    await testDb.exec(`INSERT INTO users (id, name, email, password_hash) VALUES ('${OTHER_USER_ID}', 'Other', 'other@example.com', 'x');`);
    await book(1, { show: OTHER_SHOW_ID, seats: ['B1'], status: 'CONFIRMED' }); // in 50h
    await book(2, { show: SHOW_ID, seats: ['G11', 'G10'], status: 'CONFIRMED' }); // in 30h: sooner, listed first
    await book(3, { show: PAST_SHOW_ID, seats: ['C3'], status: 'CONFIRMED' }); // already watched
    await book(4, { show: SHOW_ID, seats: ['D1'], status: 'PAYMENT_PENDING', expiresInHours: 1 }); // still payable
    await book(5, { show: SHOW_ID, seats: ['D2'], status: 'PAYMENT_PENDING', expiresInHours: -1 }); // payment window gone
    await book(6, { show: SHOW_ID, seats: ['D3'], status: 'CANCELLED' });
    await book(7, { user: OTHER_USER_ID, show: SHOW_ID, seats: ['H1'], status: 'CONFIRMED' }); // someone else's
  });

  const USER = '00000000-0000-4000-8000-000000000001';

  test('asks a guest to sign in instead of listing anything', async () => {
    for (const args of [{}, { userId: 'not-a-uuid' }]) {
      const out = await callTool('get_my_bookings', args);
      assert.equal(out.success, false);
      assert.equal(out.needsLogin, true);
      assert.deepEqual(out.bookings, []);
    }
  });

  test('lists the next shows soonest first with their date, time, seats and amount', async () => {
    const out = await callTool('get_my_bookings', { userId: USER });
    assert.equal(out.success, true);
    assert.equal(out.scope, 'upcoming');
    // Paid and still-payable only: no past, expired, cancelled or other-user booking.
    assert.deepEqual(out.bookings.map((b: Payload) => b.bookingId), [id(2), id(4), id(1)]);

    const [next] = out.bookings as Payload[];
    assert.equal(next?.movie.title, 'Interstellar');
    assert.deepEqual(next?.seats, ['G10', 'G11']);
    assert.equal(next?.ticketCount, 2);
    assert.equal(next?.amount, 200);
    assert.equal(next?.status, 'CONFIRMED');
    assert.equal(next?.isUpcoming, true);
    assert.equal(next?.payBy, null);
    assert.match(next?.time, /^\d{2}:\d{2}$/);
    assert.match(out.message, /Next show: Interstellar .* seats G10, G11/);

    const pending = (out.bookings as Payload[]).find((b) => b.bookingId === id(4));
    assert.equal(pending?.status, 'PAYMENT_PENDING');
    assert.ok(pending?.payBy);
  });

  test('"past" lists watched shows and "all" puts upcoming first', async () => {
    const past = await callTool('get_my_bookings', { userId: USER, scope: 'past' });
    assert.deepEqual(past.bookings.map((b: Payload) => b.bookingId), [id(3)]);
    assert.equal(past.bookings[0].isUpcoming, false);

    const all = await callTool('get_my_bookings', { userId: USER, scope: 'all' });
    assert.deepEqual(all.bookings.map((b: Payload) => b.bookingId), [id(2), id(4), id(1), id(3)]);
  });

  test("never returns another user's bookings, and says so plainly when there are none", async () => {
    const out = await callTool('get_my_bookings', { userId: OTHER_USER_ID });
    assert.deepEqual(out.bookings.map((b: Payload) => b.bookingId), [id(7)]);

    const none = await callTool('get_my_bookings', { userId: '00000000-0000-4000-8000-0000000000ff' });
    assert.equal(none.success, true);
    assert.equal(none.count, 0);
    assert.equal(none.message, 'No upcoming bookings found.');
  });
});
