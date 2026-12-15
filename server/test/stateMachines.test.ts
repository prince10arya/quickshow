import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEAT_STATES,
  assertSeatTransition,
  isValidSeatTransition,
} from '../src/modules/inventory/seat-state-machine.js';
import {
  BOOKING_STATES,
  BOOKING_TRANSITIONS,
  assertBookingTransition,
  isValidBookingTransition,
} from '../src/modules/bookings/booking-state-machine.js';

test('Seat State Machine: Valid transitions succeed', () => {
  assert.equal(isValidSeatTransition(SEAT_STATES.AVAILABLE, SEAT_STATES.HELD), true);
  assert.equal(isValidSeatTransition(SEAT_STATES.HELD, SEAT_STATES.BOOKED), true);
  assert.equal(isValidSeatTransition(SEAT_STATES.HELD, SEAT_STATES.AVAILABLE), true);
  assert.equal(isValidSeatTransition(SEAT_STATES.HELD, SEAT_STATES.HELD), true);
  assert.equal(isValidSeatTransition(SEAT_STATES.BOOKED, SEAT_STATES.AVAILABLE, { allowAdminRefund: true }), true);
});

test('Seat State Machine: Invalid transitions are rejected', () => {
  assert.equal(isValidSeatTransition(SEAT_STATES.AVAILABLE, SEAT_STATES.BOOKED), false);
  assert.throws(() => assertSeatTransition(SEAT_STATES.AVAILABLE, SEAT_STATES.BOOKED, 'G9'), /Invalid seat state transition/);
  assert.equal(isValidSeatTransition(SEAT_STATES.BOOKED, SEAT_STATES.HELD), false);
  assert.equal(isValidSeatTransition(SEAT_STATES.BOOKED, SEAT_STATES.AVAILABLE), false);
});

test('Booking State Machine: Valid transitions succeed', () => {
  assert.equal(isValidBookingTransition(BOOKING_STATES.PENDING, BOOKING_STATES.PAYMENT_PENDING), true);
  assert.equal(isValidBookingTransition(BOOKING_STATES.PAYMENT_PENDING, BOOKING_STATES.CONFIRMED), true);
  assert.equal(isValidBookingTransition(BOOKING_STATES.PAYMENT_PENDING, BOOKING_STATES.FAILED), true);
  assert.equal(isValidBookingTransition(BOOKING_STATES.CONFIRMED, BOOKING_STATES.REFUND_PENDING), true);
  assert.equal(isValidBookingTransition(BOOKING_STATES.REFUND_PENDING, BOOKING_STATES.REFUNDED), true);
  assert.equal(isValidBookingTransition(BOOKING_STATES.CONFIRMED, BOOKING_STATES.CONFIRMED), true, 'idempotent repeat');
});

test('Booking State Machine: Invalid transitions are rejected with a 409', () => {
  assert.equal(isValidBookingTransition(BOOKING_STATES.CONFIRMED, BOOKING_STATES.FAILED), false);
  assert.throws(
    () => assertBookingTransition(BOOKING_STATES.CONFIRMED, BOOKING_STATES.FAILED, 'book_123'),
    (error: unknown) =>
      error instanceof Error && /Invalid booking state transition/.test(error.message) && 'statusCode' in error && error.statusCode === 409
  );
  assert.equal(isValidBookingTransition(BOOKING_STATES.FAILED, BOOKING_STATES.CONFIRMED), false);
  assert.equal(isValidBookingTransition(BOOKING_STATES.REFUNDED, BOOKING_STATES.PAYMENT_PENDING), false);
});

test('Booking State Machine: the table covers every status and only terminal states are empty', () => {
  const statuses = Object.keys(BOOKING_STATES);
  assert.deepEqual(Object.keys(BOOKING_TRANSITIONS).sort(), statuses.sort());
  const terminal = Object.entries(BOOKING_TRANSITIONS)
    .filter(([, next]) => next.length === 0)
    .map(([status]) => status)
    .sort();
  assert.deepEqual(terminal, ['CANCELLED', 'FAILED', 'REFUNDED']);
});
