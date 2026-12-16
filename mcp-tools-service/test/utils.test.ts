import { before, test } from 'node:test';
import assert from 'node:assert/strict';

type DateUtils = typeof import('../src/utils/date.js');
type SeatUtils = typeof import('../src/utils/seat.js');
let dateUtils: DateUtils;
let seatUtils: SeatUtils;

before(async () => {
  // env is validated on import: no database is touched by the pure utils.
  process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
  process.env.CHAT_TIME_ZONE = 'Asia/Kolkata';
  dateUtils = await import('../src/utils/date.js');
  seatUtils = await import('../src/utils/seat.js');
});

test('formatShowDate / formatShowTime use the chat time zone', () => {
  // 20:00 UTC is 01:30 the next day in IST (UTC+5:30)
  assert.equal(dateUtils.formatShowDate('2026-12-15T20:00:00.000Z'), '2026-12-16');
  assert.equal(dateUtils.formatShowTime('2026-12-15T20:00:00.000Z'), '01:30');
  assert.equal(dateUtils.formatShowDate(new Date('2026-12-15T10:00:00.000Z')), '2026-12-15');
});

test('getRelativeDateLabel returns Today, Tomorrow or the date itself', () => {
  const now = new Date('2026-12-15T10:00:00.000Z');
  assert.equal(dateUtils.getTodayDateString(now), '2026-12-15');
  assert.equal(dateUtils.getRelativeDateLabel('2026-12-15', now), 'Today');
  assert.equal(dateUtils.getRelativeDateLabel('2026-12-16', now), 'Tomorrow');
  assert.equal(dateUtils.getRelativeDateLabel('2026-12-20', now), '2026-12-20');
});

test('seatIds builds a 10x9 grid A1..J9', () => {
  const grid = seatUtils.seatIds();
  assert.equal(grid.length, 10);
  assert.ok(grid.every((row) => row.length === 9));
  assert.equal(grid[0]?.[0], 'A1');
  assert.equal(grid[9]?.[8], 'J9');
});

test('findContiguousSeats returns the first free run in a row', () => {
  assert.deepEqual(seatUtils.findContiguousSeats([], 3), ['A1', 'A2', 'A3']);
  assert.deepEqual(seatUtils.findContiguousSeats(['A2'], 3), ['A3', 'A4', 'A5']);
  assert.deepEqual(seatUtils.findContiguousSeats(['A1', 'A2', 'A3', 'A4', 'A5'], 5), ['B1', 'B2', 'B3', 'B4', 'B5']);
});

test('findContiguousSeats never wraps across rows and respects limits', () => {
  const rowAFull = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'];
  assert.deepEqual(seatUtils.findContiguousSeats(rowAFull, 2), ['B1', 'B2']);
  assert.deepEqual(seatUtils.findContiguousSeats([], 0), []);
  assert.deepEqual(seatUtils.findContiguousSeats([], 6), []);
  assert.deepEqual(seatUtils.findContiguousSeats([], 1.5), []);
  const all = seatUtils.seatIds().flat();
  assert.deepEqual(seatUtils.findContiguousSeats(all, 1), []);
});

test('areContiguousSeats', () => {
  assert.equal(seatUtils.areContiguousSeats(['A3', 'A1', 'A2']), true);
  assert.equal(seatUtils.areContiguousSeats(['A1', 'A3']), false);
  assert.equal(seatUtils.areContiguousSeats(['A1', 'B2']), false);
  assert.equal(seatUtils.areContiguousSeats([]), false);
});

test('getSeatAvailabilityStats counts occupied seats of 90', () => {
  assert.deepEqual(seatUtils.getSeatAvailabilityStats(['A1', 'A2', 'A2']), {
    totalSeats: 90,
    occupiedCount: 2,
    availableCount: 88,
    isHouseFull: false,
  });
  const full = seatUtils.getSeatAvailabilityStats(seatUtils.seatIds().flat());
  assert.equal(full.availableCount, 0);
  assert.equal(full.isHouseFull, true);
});

// --- soft-preference ordering --------------------------------------------------------------

test('without preferences the natural order is kept and matches findContiguousSeats', async () => {
  const ranking = await import('../src/utils/preference-ranking.js');
  const occupied = ['A2', 'A3'];
  const ranked = ranking.rankContiguousGroups(occupied, 3);
  assert.deepEqual(ranked.groups[0], seatUtils.findContiguousSeats(occupied, 3));
  assert.deepEqual(ranked.unmet, []);
  assert.deepEqual(ranking.rankContiguousGroups(occupied, 3, { avoidPositions: [] }).groups, ranked.groups);
});

test('a preferred row band comes first, and within it the groups nearest the centre', async () => {
  const { rankContiguousGroups } = await import('../src/utils/preference-ranking.js');
  const back = rankContiguousGroups([], 2, { preferredPosition: 'back' });
  assert.deepEqual(back.groups[0], ['H4', 'H5']);
  assert.ok(back.groups.slice(0, 20).every((g) => ['H', 'I', 'J'].includes(g[0]?.[0] ?? '')));
  assert.deepEqual(back.unmet, []);
  assert.deepEqual(rankContiguousGroups([], 1, { preferredPosition: 'front' }).groups[0], ['A5']);
});

test('preferred seats are never offered when taken, and the shortfall is reported', async () => {
  const { rankContiguousGroups } = await import('../src/utils/preference-ranking.js');
  const backRows = ['H', 'I', 'J'].flatMap((row) => Array.from({ length: 9 }, (_, i) => `${row}${i + 1}`));
  const ranked = rankContiguousGroups(backRows, 2, { preferredPosition: 'back' });
  assert.ok(ranked.groups.length > 0);
  assert.ok(ranked.groups.every((g) => g.every((s) => !backRows.includes(s))));
  assert.deepEqual(ranked.unmet, ['back-row seats are not available together']);
});

test('an avoided band goes last, and is only reported when nothing else is left', async () => {
  const { rankContiguousGroups } = await import('../src/utils/preference-ranking.js');
  const ranked = rankContiguousGroups([], 2, { avoidPositions: ['front'] });
  assert.notEqual(ranked.groups[0]?.[0]?.[0], 'A');
  assert.ok(['A', 'B', 'C'].includes(ranked.groups.at(-1)?.[0]?.[0] ?? ''));
  const nonFront = ['D', 'E', 'F', 'G', 'H', 'I', 'J'].flatMap((row) => Array.from({ length: 9 }, (_, i) => `${row}${i + 1}`));
  const onlyFront = rankContiguousGroups(nonFront, 2, { avoidPositions: ['front'] });
  assert.deepEqual(onlyFront.unmet, ['only front-row seats are available together']);
});

test('no valid group means no ranking invented', async () => {
  const { rankContiguousGroups } = await import('../src/utils/preference-ranking.js');
  const everyOther = 'ABCDEFGHIJ'.split('').flatMap((row) => ['2', '4', '6', '8'].map((n) => `${row}${n}`));
  assert.deepEqual(rankContiguousGroups(everyOther, 2, { preferredPosition: 'back' }), { groups: [], unmet: [] });
});

test('movies are ordered by genre, never hidden, with aliases understood', async () => {
  const { rankMoviesByGenre } = await import('../src/utils/preference-ranking.js');
  const movies = [
    { id: 1, genres: ['Drama'] },
    { id: 2, genres: ['Horror'] },
    { id: 3, genres: ['Science Fiction', 'Action'] },
    { id: 4, genres: ['Comedy'] },
  ];
  assert.deepEqual(rankMoviesByGenre(movies, ['sci-fi'], ['horror']).map((m) => m.id), [3, 1, 4, 2]);
  assert.deepEqual(rankMoviesByGenre(movies).map((m) => m.id), [1, 2, 3, 4]);
  assert.equal(rankMoviesByGenre(movies, ['sci-fi'], ['horror']).length, 4);
  assert.deepEqual(rankMoviesByGenre([{ id: 9, genres: ['Horror', 'Comedy'] }, ...movies], ['comedy'], ['horror']).map((m) => m.id), [9, 4, 1, 3, 2]);
});

test('shows in the preferred part of the day come first, chronological inside each group', async () => {
  const { rankShowsByTime, timeBand } = await import('../src/utils/preference-ranking.js');
  assert.deepEqual([4, 5, 11, 12, 16, 17, 20, 21, 0].map(timeBand), ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night']);
  // IST is UTC+5:30: 04:30Z = 10:00 morning, 08:30Z = 14:00 afternoon, 13:30Z = 19:00 evening, 14:30Z = 20:00 evening
  const shows = ['2026-12-16T04:30:00Z', '2026-12-16T08:30:00Z', '2026-12-16T13:30:00Z', '2026-12-16T14:30:00Z'].map((startsAt, id) => ({ id, startsAt }));
  assert.deepEqual(rankShowsByTime(shows, 'evening').map((s) => s.id), [2, 3, 0, 1]);
  assert.deepEqual(rankShowsByTime(shows).map((s) => s.id), [0, 1, 2, 3]);
  assert.deepEqual(rankShowsByTime(shows, 'night').map((s) => s.id), [0, 1, 2, 3]);
});
