import { ApiError } from '../../utils/api-error.js';
import {
  BOOKING_SESSION_STATUS as S,
  type BookingSessionStatus,
  type BookingSessionUpdates,
  type CascadeSource,
} from './booking-session.types.js';

/**
 * Allowed next states per state. A state may always "transition" to itself.
 * `satisfies` guarantees every one of the 9 states has an entry and only lists real states.
 */
export const ALLOWED_STATUS_TRANSITIONS = {
  [S.BROWSING]: [S.BROWSING, S.MOVIE_SELECTED, S.SHOW_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.MOVIE_SELECTED]: [S.BROWSING, S.MOVIE_SELECTED, S.SHOW_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.SHOW_SELECTED]: [S.MOVIE_SELECTED, S.SHOW_SELECTED, S.AVAILABILITY_CHECKED, S.SEATS_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.AVAILABILITY_CHECKED]: [S.SHOW_SELECTED, S.AVAILABILITY_CHECKED, S.SEATS_SELECTED, S.MOVIE_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.SEATS_SELECTED]: [S.AVAILABILITY_CHECKED, S.SEATS_SELECTED, S.REVIEW, S.SHOW_SELECTED, S.MOVIE_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.REVIEW]: [S.SEATS_SELECTED, S.REVIEW, S.CONFIRMED, S.SHOW_SELECTED, S.MOVIE_SELECTED, S.CANCELLED, S.EXPIRED],
  [S.CONFIRMED]: [],
  [S.CANCELLED]: [],
  [S.EXPIRED]: [],
} as const satisfies Record<BookingSessionStatus, readonly BookingSessionStatus[]>;

/** Compile-time view of the table: the states reachable from `From`. */
export type AllowedNextStatus<From extends BookingSessionStatus> = (typeof ALLOWED_STATUS_TRANSITIONS)[From][number];

/** Final states: no way out. */
export const TERMINAL_STATUSES = [S.CONFIRMED, S.CANCELLED, S.EXPIRED] as const satisfies readonly BookingSessionStatus[];
export type TerminalStatus = (typeof TERMINAL_STATUSES)[number];

export const isTerminalStatus = (status: BookingSessionStatus): status is TerminalStatus =>
  (TERMINAL_STATUSES as readonly BookingSessionStatus[]).includes(status);

export type TransitionCheck =
  | { ok: true; from: BookingSessionStatus; to: BookingSessionStatus }
  | { ok: false; from: BookingSessionStatus; to: BookingSessionStatus; reason: string };

export const checkSessionTransition = (from: BookingSessionStatus, to: BookingSessionStatus): TransitionCheck => {
  const allowed = ALLOWED_STATUS_TRANSITIONS[from] as readonly BookingSessionStatus[] | undefined;
  if (from === to || allowed?.includes(to)) return { ok: true, from, to };
  return { ok: false, from, to, reason: `Invalid booking session transition from "${from}" to "${to}"` };
};

export const isValidSessionTransition = (from: BookingSessionStatus, to: BookingSessionStatus): boolean =>
  checkSessionTransition(from, to).ok;

/** @throws ApiError 409 when the transition is not allowed. */
export const assertSessionTransition = (
  from: BookingSessionStatus,
  to: BookingSessionStatus,
  sessionId = ''
): void => {
  const check = checkSessionTransition(from, to);
  if (!check.ok) {
    throw ApiError.of('INVALID_STATE_TRANSITION', { message: `${check.reason}${sessionId ? ` for session ${sessionId}` : ''}.` });
  }
};

/**
 * Cascade invalidation: a different movie clears show and seats; a different show clears seats.
 * The status is pulled back to MOVIE_SELECTED / SHOW_SELECTED unless the caller moves it to another state.
 * A pending confirmation refers to a specific show and seats, so it is cleared whenever those change (unless the
 * caller sets a new one in the same update). Slots and temporary preferences describe the user's wishes, not a selection,
 * so they survive.
 */
export const applyCascadeInvalidations = (
  current: CascadeSource,
  updates: BookingSessionUpdates = {}
): BookingSessionUpdates => {
  const result: BookingSessionUpdates = { ...updates };
  const clearPending = () => {
    if (updates.pendingConfirmation === undefined) result.pendingConfirmation = null;
  };

  const hasNewMovie = updates.movieId !== undefined && updates.movieId !== null;
  if (hasNewMovie && String(updates.movieId) !== String(current.movieId)) {
    result.showId = null;
    result.selectedSeats = [];
    result.seatCount = 0;
    clearPending();
    if (!result.status || result.status === current.status) result.status = S.MOVIE_SELECTED;
    return result;
  }

  const hasNewShow = updates.showId !== undefined && updates.showId !== null;
  if (hasNewShow && String(updates.showId) !== String(current.showId)) {
    result.selectedSeats = [];
    result.seatCount = 0;
    clearPending();
    if (!result.status || result.status === current.status) result.status = S.SHOW_SELECTED;
    return result;
  }

  if (updates.selectedSeats !== undefined && current.selectedSeats !== undefined) {
    const before = [...current.selectedSeats].sort().join(',');
    const after = [...updates.selectedSeats].sort().join(',');
    if (before !== after) clearPending();
  }

  return result;
};
