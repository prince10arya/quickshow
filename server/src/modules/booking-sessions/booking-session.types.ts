import { z } from 'zod';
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

/** How long after it expired a conversation's session can still seed its replacement. */
export const BOOKING_SESSION_RECOVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Upper bound for temporary preferences kept on one session. The oldest are dropped first. */
export const MAX_TEMPORARY_PREFERENCES = 20;

/**
 * Working-memory slots beyond the movie / show / seat selection. Every field is optional and nullable: a partial update
 * merges into the stored object and `null` clears a slot.
 */
export const bookingSlotsSchema = z
  .object({
    /** Last classified user intent (the retriever's intent label). */
    intent: z.string().min(1).max(40).nullable(),
    genre: z.string().min(1).max(60).nullable(),
    /** ISO date, YYYY-MM-DD. */
    preferredDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    preferredTime: z.enum(['morning', 'afternoon', 'evening', 'night']).nullable(),
    cinema: z.string().min(1).max(100).nullable(),
    budgetMax: z.number().positive().finite().nullable(),
    seatPreferences: z.array(z.string().min(1).max(40)).max(10),
    /** The booking is for someone else, so it must not teach the system the user's own taste. */
    bookingForOther: z.boolean().nullable(),
    /** A "do you want me to remember that?" question that is waiting for the user's answer. */
    pendingPreference: z
      .object({
        key: z.string().min(1).max(60),
        value: z.string().min(1).max(60),
        polarity: z.enum(['positive', 'negative']),
      })
      .strict()
      .nullable(),
  })
  .partial()
  .strict();
export type BookingSlots = z.infer<typeof bookingSlotsSchema>;

/** A preference that applies to this booking only. It never reaches permanent memory. */
export interface TemporaryPreference {
  key: string;
  value: string;
  polarity: 'positive' | 'negative';
  /** ISO timestamp of the latest time the user stated it. */
  recordedAt: string;
}

export const temporaryPreferenceSchema = z.object({
  key: z.string().min(1).max(60),
  value: z.string().min(1).max(60),
  polarity: z.enum(['positive', 'negative']),
  recordedAt: z.string().min(1),
});

/** A mutating step that is waiting for the user's explicit yes. Cleared whenever what it refers to changes. */
export const pendingConfirmationSchema = z.object({
  action: z.enum(['seat_reservation', 'booking_confirmation', 'booking_cancellation']),
  showId: z.string().min(1).nullable(),
  seats: z.array(z.string().min(1)).max(10),
  amount: z.number().nonnegative().nullable(),
  requestedAt: z.string().min(1),
});
export type PendingConfirmation = z.infer<typeof pendingConfirmationSchema>;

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
  slots: BookingSlots;
  temporaryPreferences: TemporaryPreference[];
  pendingConfirmation: PendingConfirmation | null;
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
  slots?: BookingSlots;
  temporaryPreferences?: readonly TemporaryPreference[];
  pendingConfirmation?: PendingConfirmation | null;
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
  /** Merged into the stored slots; a `null` value clears that slot. */
  slots?: BookingSlots;
  /** Replaces the stored list. */
  temporaryPreferences?: readonly TemporaryPreference[];
  /** `null` clears it. */
  pendingConfirmation?: PendingConfirmation | null;
  expiresAt?: Date | null;
}

/** What `applyCascadeInvalidations` needs to know about the current session. */
export type CascadeSource = Pick<BookingSession, 'movieId' | 'showId' | 'status'> &
  Partial<Pick<BookingSession, 'selectedSeats'>>;

/** Tool names whose output deterministically drives the session (see `handleToolResult`). */
export const BOOKING_TOOL_NAMES = [
  'get_movie_details',
  'search_upcoming_shows',
  'check_show_availability',
  'suggest_contiguous_seats',
  'prepare_booking_summary',
] as const;

export type BookingToolName = (typeof BOOKING_TOOL_NAMES)[number];
