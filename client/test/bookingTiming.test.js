import assert from 'node:assert/strict';
import test from 'node:test';
import { describeShowTiming, formatShowMoment } from '../src/components/chat/agent/bookingTiming.js';

// 2026-12-16 10:00 IST
const NOW = Date.parse('2026-12-16T04:30:00Z');
const at = (iso) => describeShowTiming(iso, NOW);

test('describeShowTiming: counts in cinema-local days and flags what is close', () => {
  assert.deepEqual(at('2026-12-16T04:30:00Z'.replace('04:30', '04:59')), { label: 'Starts in 29 min', state: 'soon' });
  assert.deepEqual(at('2026-12-16T12:30:00Z'), { label: 'Today · in 8h', state: 'soon' });
  // 00:30 IST tomorrow is only 14h away but is still "Tomorrow".
  assert.deepEqual(at('2026-12-16T19:00:00Z'), { label: 'Tomorrow', state: 'upcoming' });
  assert.deepEqual(at('2026-12-19T13:00:00Z'), { label: 'In 3 days', state: 'upcoming' });
  assert.deepEqual(at('2026-12-16T01:00:00Z'), { label: 'Watched', state: 'past' });
  assert.equal(at('garbage'), null);
});

test('formatShowMoment: date and time in cinema time', () => {
  assert.deepEqual(formatShowMoment('2026-12-19T13:00:00Z'), { date: 'Sat, 19 Dec', time: '6:30 pm' });
  assert.deepEqual(formatShowMoment('nope'), { date: '', time: '' });
});
