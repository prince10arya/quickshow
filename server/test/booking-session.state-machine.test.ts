import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALLOWED_STATUS_TRANSITIONS,
  applyCascadeInvalidations,
  assertSessionTransition,
  checkSessionTransition,
  isTerminalStatus,
  isValidSessionTransition,
  TERMINAL_STATUSES,
} from '../src/modules/booking-sessions/booking-session.state-machine.js';
import { BOOKING_SESSION_STATUS as S, type BookingSessionStatus } from '../src/modules/booking-sessions/booking-session.types.js';

const ALL_STATES: BookingSessionStatus[] = [
  'browsing', 'movie_selected', 'show_selected', 'availability_checked', 'seats_selected', 'review', 'confirmed', 'cancelled', 'expired',
];

describe('booking session state machine', () => {
  it('defines a transition entry for every one of the 9 states', () => {
    assert.deepEqual(Object.keys(ALLOWED_STATUS_TRANSITIONS).sort(), [...ALL_STATES].sort());
  });

  it('allows the legal forward path', () => {
    const path = [S.BROWSING, S.MOVIE_SELECTED, S.SHOW_SELECTED, S.AVAILABILITY_CHECKED, S.SEATS_SELECTED, S.REVIEW, S.CONFIRMED];
    for (let i = 0; i < path.length - 1; i += 1) {
      assert.equal(isValidSessionTransition(path[i]!, path[i + 1]!), true, `${path[i]} -> ${path[i + 1]}`);
    }
  });

  it('forbids skipping steps', () => {
    assert.equal(isValidSessionTransition(S.BROWSING, S.CONFIRMED), false);
    assert.equal(isValidSessionTransition(S.BROWSING, S.SEATS_SELECTED), false);
    assert.equal(isValidSessionTransition(S.MOVIE_SELECTED, S.REVIEW), false);
    assert.equal(isValidSessionTransition(S.AVAILABILITY_CHECKED, S.REVIEW), false);
  });

  it('allows stepping back and idempotent self transitions', () => {
    assert.equal(isValidSessionTransition(S.REVIEW, S.SEATS_SELECTED), true);
    assert.equal(isValidSessionTransition(S.SEATS_SELECTED, S.MOVIE_SELECTED), true);
    for (const state of ALL_STATES) assert.equal(isValidSessionTransition(state, state), true);
  });

  it('terminal states have no way out (except to themselves) and every non-terminal can cancel or expire', () => {
    assert.deepEqual([...TERMINAL_STATUSES].sort(), ['cancelled', 'confirmed', 'expired']);
    for (const terminal of TERMINAL_STATUSES) {
      assert.equal(isTerminalStatus(terminal), true);
      for (const to of ALL_STATES) assert.equal(isValidSessionTransition(terminal, to), to === terminal);
    }
    for (const state of ALL_STATES.filter((s) => !isTerminalStatus(s))) {
      assert.equal(isValidSessionTransition(state, S.CANCELLED), true);
      assert.equal(isValidSessionTransition(state, S.EXPIRED), true);
    }
  });

  it('checkSessionTransition returns a discriminated result', () => {
    const ok = checkSessionTransition(S.BROWSING, S.MOVIE_SELECTED);
    assert.equal(ok.ok, true);
    const bad = checkSessionTransition(S.BROWSING, S.CONFIRMED);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.reason, /Invalid booking session transition/);
  });

  it('assertSessionTransition throws a 409 ApiError for illegal moves', () => {
    assert.throws(
      () => assertSessionTransition(S.BROWSING, S.CONFIRMED, 'abc'),
      (error: { statusCode?: number; message?: string }) =>
        error.statusCode === 409 && /Invalid booking session transition from "browsing" to "confirmed" for session abc/.test(error.message ?? '')
    );
    assert.doesNotThrow(() => assertSessionTransition(S.REVIEW, S.CONFIRMED));
  });

  describe('cascade invalidation', () => {
    const current = { movieId: 'movie_1', showId: 'show_100', status: S.SEATS_SELECTED } as const;

    it('a different movie clears show and seats and falls back to movie_selected', () => {
      const result = applyCascadeInvalidations(current, { movieId: 'movie_2', movieTitle: 'Inception' });
      assert.equal(result.movieId, 'movie_2');
      assert.equal(result.movieTitle, 'Inception');
      assert.equal(result.showId, null);
      assert.deepEqual(result.selectedSeats, []);
      assert.equal(result.seatCount, 0);
      assert.equal(result.status, S.MOVIE_SELECTED);
    });

    it('a different show clears seats and falls back to show_selected', () => {
      const result = applyCascadeInvalidations(current, { showId: 'show_200' });
      assert.equal(result.showId, 'show_200');
      assert.deepEqual(result.selectedSeats, []);
      assert.equal(result.seatCount, 0);
      assert.equal(result.status, S.SHOW_SELECTED);
    });

    it('keeps an explicit different target status', () => {
      const result = applyCascadeInvalidations({ ...current, status: S.MOVIE_SELECTED }, { showId: 'show_200', status: S.SHOW_SELECTED });
      assert.equal(result.status, S.SHOW_SELECTED);
    });

    it('does nothing when the movie/show are unchanged or absent', () => {
      assert.deepEqual(applyCascadeInvalidations(current, { movieId: 'movie_1', showId: 'show_100' }), { movieId: 'movie_1', showId: 'show_100' });
      assert.deepEqual(applyCascadeInvalidations(current, { selectedSeats: ['A1'], seatCount: 1 }), { selectedSeats: ['A1'], seatCount: 1 });
      assert.deepEqual(applyCascadeInvalidations(current, { showId: null }), { showId: null });
    });

    it('does not mutate its input', () => {
      const updates = { movieId: 'movie_2' };
      applyCascadeInvalidations(current, updates);
      assert.deepEqual(updates, { movieId: 'movie_2' });
    });
  });
});
