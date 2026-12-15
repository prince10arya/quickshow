import { ApiError } from '../../utils/api-error.js';

export const SEAT_STATES = {
  AVAILABLE: 'AVAILABLE',
  HELD: 'HELD',
  BOOKED: 'BOOKED',
} as const;

export type SeatState = (typeof SEAT_STATES)[keyof typeof SEAT_STATES];

/** Source state -> the states it may move to. */
export const SEAT_TRANSITIONS = {
  AVAILABLE: ['HELD'],
  HELD: ['BOOKED', 'AVAILABLE'],
  BOOKED: ['AVAILABLE'], // only through a refund / admin action
} as const satisfies Record<SeatState, readonly SeatState[]>;

export interface SeatTransitionOptions {
  allowAdminRefund?: boolean;
}

const isListedTransition = (from: SeatState, to: SeatState): boolean =>
  (SEAT_TRANSITIONS[from] as readonly SeatState[]).includes(to);

export const isValidSeatTransition = (
  from: SeatState,
  to: SeatState,
  options: SeatTransitionOptions = {}
): boolean => {
  if (from === to) return true; // idempotent no-op
  if (!isListedTransition(from, to)) return false;
  // BOOKED -> AVAILABLE needs explicit administrative / refund permission.
  if (from === 'BOOKED' && to === 'AVAILABLE') return Boolean(options.allowAdminRefund);
  return true;
};

export const assertSeatTransition = (
  from: SeatState,
  to: SeatState,
  seatId = '',
  options: SeatTransitionOptions = {}
): void => {
  if (!isValidSeatTransition(from, to, options)) {
    throw ApiError.of('INVALID_STATE_TRANSITION', { message: `Invalid seat state transition from ${from} to ${to}${seatId ? ` for seat ${seatId}` : ''}.` });
  }
};
