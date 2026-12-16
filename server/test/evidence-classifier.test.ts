import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
const { classifyBooking, seatPosition, timeBucket, canonicalGenre } = await import('../src/modules/memory/evidence-classifier.js');

const BOOKING = '33333333-3333-4333-8333-333333333333';
const USER = '22222222-2222-4222-8222-222222222222';
const facts = (o: Partial<Parameters<typeof classifyBooking>[0]['facts']> = {}) => ({
  bookingId: BOOKING,
  userId: USER,
  status: 'CONFIRMED',
  seatIds: ['H4', 'H5'],
  startHour: 19,
  genres: ['Science Fiction', 'Action'],
  confirmedAt: new Date(Date.UTC(2026, 0, 1)),
  ...o,
});
const run = (o: Partial<Parameters<typeof classifyBooking>[0]> & { facts?: ReturnType<typeof facts> } = {}) =>
  classifyBooking({ facts: facts(), sessionId: null, forOther: false, recommendation: null, ...o });
const shape = (e: ReturnType<typeof run>) => e.events.map((x) => [x.key, x.value, x.evidenceSource, x.scope]).sort();

describe('helpers', () => {
  it('maps seats to a row band and ignores an even split', () => {
    assert.equal(seatPosition(['A1', 'B2']), 'front');
    assert.equal(seatPosition(['E1', 'F2', 'G3']), 'middle');
    assert.equal(seatPosition(['J1', 'J2', 'A1']), 'back');
    assert.equal(seatPosition(['A1', 'J1']), null);
    assert.equal(seatPosition([]), null);
    assert.equal(seatPosition(['Z9']), null);
  });
  it('buckets show hours', () => {
    assert.deepEqual([4, 5, 11, 12, 16, 17, 20, 21, 23, 0].map(timeBucket), ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night', 'night']);
  });
  it('canonicalises genres and drops unusable names', () => {
    assert.equal(canonicalGenre('Science Fiction'), 'sci-fi');
    assert.equal(canonicalGenre(' Action '), 'action');
    assert.equal(canonicalGenre('TV Movie 2'), null);
  });
});

describe('classifyBooking', () => {
  it('turns an ordinary booking into independent selections for seats, time and each genre', () => {
    const r = run();
    assert.equal(r.skipped, null);
    assert.deepEqual(shape(r), [
      ['preferred_genre', 'action', 'independent_selection', 'permanent'],
      ['preferred_genre', 'sci-fi', 'independent_selection', 'permanent'],
      ['preferred_seat_position', 'back', 'independent_selection', 'permanent'],
      ['preferred_time', 'evening', 'independent_selection', 'permanent'],
    ]);
    assert.ok(r.events.every((e) => e.eventType === 'booking_completed' && e.polarity === 'positive' && e.bookingId === BOOKING));
  });

  it('learns nothing from a booking that did not complete', () => {
    for (const status of ['FAILED', 'EXPIRED', 'PENDING', 'PAYMENT_PENDING', 'CANCELLED']) {
      const r = run({ facts: facts({ status }) });
      assert.deepEqual([r.events, r.skipped], [[], 'booking_not_confirmed'], status);
    }
  });

  it('records a booking for someone else with no weight and no permanent scope', () => {
    const r = run({ forOther: true });
    assert.ok(r.events.length > 0);
    assert.ok(r.events.every((e) => e.evidenceSource === 'booking_for_other' && e.scope === 'session'));
  });

  it('seats taken straight from the suggestion count as acceptance, only for the seat evidence', () => {
    const r = run({ recommendation: { id: 'rec-1', recommendedSeats: ['H5', 'H4'] } });
    assert.equal(r.resolution?.outcome, 'accepted');
    const seat = r.events.find((e) => e.key === 'preferred_seat_position');
    assert.deepEqual([seat?.evidenceSource, seat?.recommendationId], ['recommendation_accepted', 'rec-1']);
    assert.equal(r.events.find((e) => e.key === 'preferred_time')?.evidenceSource, 'independent_selection');
  });

  it('seats changed from the suggestion count as a modification', () => {
    const r = run({ recommendation: { id: 'rec-1', recommendedSeats: ['C4', 'C5'] } });
    assert.equal(r.resolution?.outcome, 'modified');
    assert.equal(r.events.find((e) => e.key === 'preferred_seat_position')?.evidenceSource, 'recommendation_modified');
  });

  it('a booking for someone else beats the recommendation attribution', () => {
    const r = run({ forOther: true, recommendation: { id: 'rec-1', recommendedSeats: ['H4', 'H5'] } });
    assert.ok(r.events.every((e) => e.evidenceSource === 'booking_for_other'));
  });

  it('gives the same idempotency keys when the same booking is classified again', () => {
    const keys = (r: ReturnType<typeof run>) => r.events.map((e) => e.idempotencyKey).sort();
    assert.deepEqual(keys(run()), keys(run({ sessionId: 'another', recommendation: null })));
    assert.equal(new Set(keys(run())).size, run().events.length);
  });

  it('has no seat evidence when the seats give no clear band', () => {
    const r = run({ facts: facts({ seatIds: ['A1', 'J1'] }) });
    assert.ok(!r.events.some((e) => e.key === 'preferred_seat_position'));
  });
});
