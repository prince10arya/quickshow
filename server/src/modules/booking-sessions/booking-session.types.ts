import type { bookingSessionStatusEnum } from '../../db/schema/enums.schema.js';

export type BookingSessionStatus = (typeof bookingSessionStatusEnum.enumValues)[number];

export const BOOKING_SESSION_STATUS = {
  BROWSING: 'browsing',
  MOVIE_SELECTED: 'movie_selected',
  SHOW_SELECTED: 'show_selected',
  AVAILABILITY_CHECKED: 'availability_checked',
  SEATS_SELECTED: 'seats_selected',
  REVIEW: 'review',
  CONFIRMED: 'confirmed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
} as const satisfies Record<string, BookingSessionStatus>;

/** Default theatre (column default). */
export const DEFAULT_THEATRE_ID = 'QuickShow Cinema Main';

/** A booking session lives 15 minutes from creation (no TTL index in Postgres, see `expireStaleSessions`). */
export const BOOKING_SESSION_TTL_MS = 15 * 60 * 1000;

export interface BookingSession {
  id: string;
  /** null = guest. */
  userId: string | null;
  conversationId: string;
  movieId: string | null;
  /** Derived by joining `movies`; there is no title column on the session. */
  movieTitle: string | null;
  showId: string | null;
  theatreId: string;
  seatCount: number;
  selectedSeats: string[];
  status: BookingSessionStatus;
  /** Optimistic lock counter, incremented on every write. */
  version: number;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateBookingSessionInput {
  userId?: string | null;
  conversationId: string;
  movieId?: string | null;
  showId?: string | null;
  theatreId?: string;
  seatCount?: number;
  selectedSeats?: readonly string[];
  status?: BookingSessionStatus;
  /** Defaults to now + 15 min. */
  expiresAt?: Date | null;
}

/**
 * Fields a caller may change. `undefined` = untouched.
 * `movieTitle` is accepted for convenience but never stored (it is derived from `movies`).
 * `movieId`/`showId` that do not reference an existing movie/show are stored as null.
 */
export interface BookingSessionUpdates {
  movieId?: string | null;
  movieTitle?: string | null;
  showId?: string | null;
  theatreId?: string;
  seatCount?: number;
  selectedSeats?: readonly string[];
  status?: BookingSessionStatus;
  expiresAt?: Date | null;
}

/** What `applyCascadeInvalidations` needs to know about the current session. */
export type CascadeSource = Pick<BookingSession, 'movieId' | 'showId' | 'status'>;

/** Tool names whose output deterministically drives the session (see `handleToolResult`). */
export const BOOKING_TOOL_NAMES = [
  'get_movie_details',
  'search_upcoming_shows',
  'check_show_availability',
  'suggest_contiguous_seats',
  'prepare_booking_summary',
] as const;

export type BookingToolName = (typeof BOOKING_TOOL_NAMES)[number];
