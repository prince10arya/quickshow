import type { bookingStatusEnum } from '../../db/schema/enums.schema.js';
import { ApiError } from '../../utils/api-error.js';

/** The 7 booking states, taken from the Postgres enum so the two can never drift apart. */
export type BookingStatus = (typeof bookingStatusEnum.enumValues)[number];

export const BOOKING_STATES = {
  PENDING: 'PENDING',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  CONFIRMED: 'CONFIRMED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const satisfies { [S in BookingStatus]: S };

/**
 * Source state -> the states it may move to. `satisfies` makes the table exhaustive: adding a
 * status to the enum without listing it here is a compile error.
 */
export const BOOKING_TRANSITIONS = {
  PENDING: ['PAYMENT_PENDING', 'FAILED'],
  PAYMENT_PENDING: ['CONFIRMED', 'FAILED'],
  CONFIRMED: ['REFUND_PENDING', 'CANCELLED'],
  REFUND_PENDING: ['REFUNDED', 'CONFIRMED'],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: [],
} as const satisfies Record<BookingStatus, readonly BookingStatus[]>;

/** The statuses reachable in one step from `S`. */
export type NextBookingStatus<S extends BookingStatus> = (typeof BOOKING_TRANSITIONS)[S][number];

/** States a booking can still be paid or failed from. */
export type OpenBookingStatus = 'PENDING' | 'PAYMENT_PENDING';

export const isOpenBookingStatus = (status: BookingStatus): status is OpenBookingStatus =>
  status === 'PENDING' || status === 'PAYMENT_PENDING';

export const isValidBookingTransition = (from: BookingStatus, to: BookingStatus): boolean => {
  if (from === to) return true; // idempotent repeat
  return (BOOKING_TRANSITIONS[from] as readonly BookingStatus[]).includes(to);
};

export const assertBookingTransition = (from: BookingStatus, to: BookingStatus, bookingId = ''): void => {
  if (!isValidBookingTransition(from, to)) {
    throw ApiError.of('INVALID_STATE_TRANSITION', {
      message: `Invalid booking state transition from ${from} to ${to}${bookingId ? ` on booking ${bookingId}` : ''}.`,
    });
  }
};
