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
