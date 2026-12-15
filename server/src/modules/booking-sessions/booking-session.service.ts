import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/api-error.js';
import { bookingSessionRepository } from './booking-session.repository.js';
import {
  applyCascadeInvalidations,
  assertSessionTransition,
} from './booking-session.state-machine.js';
import {
  BOOKING_SESSION_STATUS,
  type BookingSession,
  type BookingSessionUpdates,
} from './booking-session.types.js';

/** The repository surface the service needs (lets tests inject a fake). */
export type BookingSessionRepositoryPort = Pick<
  typeof bookingSessionRepository,
  'findActiveByConversation' | 'findById' | 'create' | 'updateWithVersion' | 'terminateSession' | 'expireStale'
>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Accepts string or numeric ids; anything else is "no id". */
const asId = (value: unknown): string | null => {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};

const asNonEmptyString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asSeatList = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.map((seat) => String(seat)) : null;

/**
 * Maps a tool result to session updates. Pure and deterministic: the session is driven by application code,
 * never by what the LLM claims. Returns null when the output carries nothing to record.
 */
export const sessionUpdatesFromToolResult = (toolName: string, output: unknown): BookingSessionUpdates | null => {
  if (!isRecord(output) && !Array.isArray(output)) return null;

  switch (toolName) {
    case 'get_movie_details': {
      if (!isRecord(output)) return null;
      const movie = isRecord(output.movie) ? output.movie : output.title ? output : null;
      if (!movie) return null;
      const movieId = asId(movie.id ?? movie._id);
      const movieTitle = asNonEmptyString(movie.title);
      if (!movieId && !movieTitle) return null;
      return {
        ...(movieId ? { movieId } : {}),
        ...(movieTitle ? { movieTitle } : {}),
        status: BOOKING_SESSION_STATUS.MOVIE_SELECTED,
      };
    }

    case 'search_upcoming_shows': {
      if (!isRecord(output)) return null;
      const showId = asId(output.showId);
      if (showId) return { showId, status: BOOKING_SESSION_STATUS.SHOW_SELECTED };
      if (Array.isArray(output.shows) && output.shows.length === 1) {
        const single: unknown = output.shows[0];
        const singleId = isRecord(single) ? asId(single.id ?? single._id) : null;
        if (singleId) return { showId: singleId, status: BOOKING_SESSION_STATUS.SHOW_SELECTED };
      }
      return null;
    }

    case 'check_show_availability': {
      if (!isRecord(output) || !(output.showId || output.success)) return null;
      const showId = asId(output.showId);
      return { ...(showId ? { showId } : {}), status: BOOKING_SESSION_STATUS.AVAILABILITY_CHECKED };
    }

    case 'suggest_contiguous_seats': {
      const seats = asSeatList(isRecord(output) ? output.seats : output);
      if (!seats || seats.length === 0) return null;
      return { selectedSeats: seats, seatCount: seats.length, status: BOOKING_SESSION_STATUS.SEATS_SELECTED };
    }

    case 'prepare_booking_summary': {
      if (!isRecord(output)) return null;
      const summary = isRecord(output.bookingSummary) ? output.bookingSummary : output;
      const movieId = asId(summary.movieId);
      const movieTitle = asNonEmptyString(summary.movieTitle);
      const showId = asId(summary.showId);
      const seats = asSeatList(summary.seats);
      return {
        ...(movieId ? { movieId } : {}),
        ...(movieTitle ? { movieTitle } : {}),
        ...(showId ? { showId } : {}),
        ...(seats ? { selectedSeats: seats, seatCount: seats.length } : {}),
        status: BOOKING_SESSION_STATUS.REVIEW,
      };
    }

    default:
      return null;
  }
};

export class BookingSessionService {
  constructor(private readonly repo: BookingSessionRepositoryPort = bookingSessionRepository) {}

  /** The conversation's active session (expired ones are skipped), or a brand new `browsing` session. */
  async getOrCreateSession(userId: string | null, conversationId: string): Promise<BookingSession> {
    const existing = await this.repo.findActiveByConversation(conversationId);
    if (existing) return existing;
    return this.repo.create({
      userId: userId || null,
      conversationId,
      status: BOOKING_SESSION_STATUS.BROWSING,
    });
  }

  /** The conversation's active session or null (no creation). */
  getActiveSession(conversationId: string): Promise<BookingSession | null> {
    return this.repo.findActiveByConversation(conversationId);
  }

  /**
   * Applies cascade invalidation, validates the status transition, then writes with optimistic locking.
   * @param expectedVersion defaults to the version just read (so only a concurrent write between read and write conflicts).
   * @throws ApiError 404 unknown session, 409 illegal transition or stale version.
   */
  async updateSession(
    sessionId: string,
    updates: BookingSessionUpdates = {},
    expectedVersion?: number
  ): Promise<BookingSession> {
    const current = await this.repo.findById(sessionId);
    if (!current) throw ApiError.of('BOOKING_SESSION_NOT_FOUND', { message: `Booking session ${sessionId} not found` });

    const versionToUse = typeof expectedVersion === 'number' ? expectedVersion : current.version;
    const sanitized = applyCascadeInvalidations(current, updates);

    if (sanitized.status && sanitized.status !== current.status) {
      assertSessionTransition(current.status, sanitized.status, sessionId);
    }

    try {
      const updated = await this.repo.updateWithVersion(sessionId, versionToUse, sanitized);
      logger.info(
        `[Server:Booking] booking_state_updated | session: ${sessionId} | status: ${updated.status} | version: ${updated.version}`
      );
      return updated;
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 409) {
        logger.warn(`[Server:Booking] booking_state_conflict | session: ${sessionId} | expectedVersion: ${versionToUse}`);
      }
      throw error;
    }
  }

  /**
   * Deterministically updates the session from a tool result (get_movie_details, search_upcoming_shows,
   * check_show_availability, suggest_contiguous_seats, prepare_booking_summary). Unknown tools or empty
   * outputs return the session unchanged.
   */
  async handleToolResult(session: BookingSession | null, toolName: string, output: unknown): Promise<BookingSession | null> {
    if (!session || !toolName || !output) return session;
    const updates = sessionUpdatesFromToolResult(toolName, output);
    if (!updates || Object.keys(updates).length === 0) return session;
    return this.updateSession(session.id, updates, session.version);
  }

  /** Marks the session cancelled (e.g. user abandoned the flow). */
  async cancelSession(sessionId: string): Promise<BookingSession> {
    const session = await this.repo.terminateSession(sessionId, BOOKING_SESSION_STATUS.CANCELLED);
    if (!session) throw ApiError.of('BOOKING_SESSION_NOT_FOUND', { message: `Booking session ${sessionId} not found` });
    return session;
  }

  /**
   * Replaces the Mongo TTL index: expires every overdue non-terminal session. Returns the number expired.
   * Not scheduled by this module; call it from a cron/Inngest job.
   */
  expireStaleSessions(): Promise<number> {
    return this.repo.expireStale();
  }
}

export const bookingSessionService = new BookingSessionService();

/** Convenience wrapper for schedulers (cron / Inngest): `await expireStaleSessions()`. */
export const expireStaleSessions = (): Promise<number> => bookingSessionService.expireStaleSessions();
