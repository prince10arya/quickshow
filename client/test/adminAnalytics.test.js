import assert from 'node:assert/strict';
import test from 'node:test';
import {
  averageOccupancy,
  buildDailySeries,
  occupancyOf,
  percentChange,
  periodTotals,
  statusBreakdown,
  timeAgo,
  topMovies,
} from '../src/lib/adminAnalytics.js';

const NOW = new Date(2026, 11, 16, 15, 0, 0); // 16 Dec 2026, local time

const at = (daysAgo, hour = 12) => new Date(2026, 11, 16 - daysAgo, hour, 0, 0).toISOString();

const booking = (id, daysAgo, amount, seats, status = 'CONFIRMED', movie = { _id: 'm1', title: 'Bad Day' }) => ({
  _id: id,
  status,
  amount,
  bookedSeats: seats,
  createdAt: at(daysAgo),
  show: { _id: 's1', movie },
});

const bookings = [
  booking('b1', 0, 500, ['A1', 'A2']),
  booking('b2', 0, 250, ['B1']),
  booking('b3', 1, 750, ['C1', 'C2', 'C3'], 'CONFIRMED', { _id: 'm2', title: 'Paper Harbour' }),
  booking('b4', 2, 250, ['D1'], 'PENDING'),
  booking('b5', 9, 1000, ['E1', 'E2', 'E3', 'E4']),
  booking('b6', 40, 300, ['F1']),
  { _id: 'bad', status: 'CONFIRMED', amount: 'oops', createdAt: 'not-a-date', show: null },
];

test('buildDailySeries fills every day and counts confirmed bookings only', () => {
  const series = buildDailySeries(bookings, 7, NOW);
  assert.equal(series.length, 7);
  assert.equal(series.at(-1).key, '2026-12-16');
  assert.equal(series.at(-1).revenue, 750);
  assert.equal(series.at(-1).bookings, 2);
  assert.equal(series.at(-1).seats, 3);
  assert.equal(series.at(-2).revenue, 750);
  assert.equal(series.at(-3).revenue, 0, 'pending booking is not revenue');
  assert.equal(series.reduce((n, d) => n + d.bookings, 0), 3, 'the 9-day-old booking is outside a 7-day window');
});

test('periodTotals compares a window with the one before it', () => {
  const { current, previous } = periodTotals(bookings, 7, NOW);
  assert.equal(current.revenue, 1500);
  assert.equal(current.bookings, 3);
  assert.equal(current.all, 4);
  assert.equal(previous.revenue, 1000);
  assert.equal(previous.bookings, 1);
  assert.equal(percentChange(current.revenue, previous.revenue), 50);
  assert.equal(percentChange(5, 0), null);
});

test('topMovies ranks by revenue or bookings and ignores unpaid bookings', () => {
  const byRevenue = topMovies(bookings, { by: 'revenue', limit: 5 });
  assert.deepEqual(byRevenue.map((m) => m.title), ['Bad Day', 'Paper Harbour', 'Unknown movie']);
  assert.equal(byRevenue[0].revenue, 500 + 250 + 1000 + 300);
  const byBookings = topMovies(bookings, { by: 'bookings', limit: 1 });
  assert.equal(byBookings.length, 1);
  assert.equal(byBookings[0].title, 'Bad Day');
  assert.equal(byBookings[0].bookings, 4);
});

test('statusBreakdown orders known statuses and keeps unknown ones', () => {
  const rows = statusBreakdown([{ status: 'PENDING' }, { status: 'CONFIRMED' }, { status: 'CONFIRMED' }, { status: 'WEIRD' }, {}]);
  assert.deepEqual(rows.map((r) => [r.status, r.count]), [['CONFIRMED', 2], ['PENDING', 1], ['WEIRD', 1], ['UNKNOWN', 1]]);
});

test('occupancy handles missing and full seat maps', () => {
  assert.deepEqual(occupancyOf({ occupiedSeats: { A1: 'u', A2: 'u' } }, 10), { sold: 2, capacity: 10, pct: 20 });
  assert.equal(occupancyOf({}, 10).sold, 0);
  assert.equal(occupancyOf({ occupiedSeats: null }, 10).pct, 0);
  assert.equal(averageOccupancy([], 10), null);
  assert.equal(averageOccupancy([{ occupiedSeats: { A1: 1 } }, { occupiedSeats: {} }], 10), 5);
});

test('timeAgo returns compact relative labels', () => {
  assert.equal(timeAgo(new Date(NOW - 30 * 1000), NOW), 'just now');
  assert.equal(timeAgo(new Date(NOW - 5 * 60 * 1000), NOW), '5m ago');
  assert.equal(timeAgo(new Date(NOW - 3 * 3600 * 1000), NOW), '3h ago');
  assert.equal(timeAgo(new Date(NOW - 2 * 86400 * 1000), NOW), '2d ago');
  assert.equal(timeAgo('garbage', NOW), '');
});
