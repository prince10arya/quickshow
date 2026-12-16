import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/api-error.js';
import { bookingSessionRepository } from './booking-session.repository.js';
import {
  applyCascadeInvalidations,
  assertSessionTransition,
} from './booking-session.state-machine.js';
import {
  BOOKING_SESSION_RECOVERY_WINDOW_MS,
  BOOKING_SESSION_STATUS,
  MAX_TEMPORARY_PREFERENCES,
  bookingSlotsSchema,
  pendingConfirmationSchema,
  temporaryPreferenceSchema,
  type BookingSession,
  type BookingSessionUpdates,
  type TemporaryPreference,
} from './booking-session.types.js';

/**
 * The repository surface the service needs (lets tests inject a fake).
 * `findLatestExpired` is optional: without it an expired session is simply replaced by an empty one.
 */
export type BookingSessionRepositoryPort = Pick<
  typeof bookingSessionRepository,
  'findActiveByConversation' | 'findById' | 'create' | 'updateWithVersion' | 'terminateSession' | 'expireStale'
> &
  Partial<Pick<typeof bookingSessionRepository, 'findLatestExpired'>>;

/** A temporary preference as a caller states it; the service stamps `recordedAt`. */
export type TemporaryPreferenceInput = Omit<TemporaryPreference, 'recordedAt'>;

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

  /**
   * The conversation's active session, or a new one. When the previous session just expired, the new one inherits what the
   * user said they want (movie, slots, temporary preferences) but not what depended on live inventory (show, seats, a
   * pending confirmation): holds are gone and showtimes may have passed.
   */
  async getOrCreateSession(userId: string | null, conversationId: string): Promise<BookingSession> {
    const existing = await this.repo.findActiveByConversation(conversationId);
    if (existing) return existing;

    const previous = await this.recoverableSession(conversationId);
    return this.repo.create({
      userId: userId || null,
      conversationId,
      status: previous?.movieId ? BOOKING_SESSION_STATUS.MOVIE_SELECTED : BOOKING_SESSION_STATUS.BROWSING,
      ...(previous
        ? {
            movieId: previous.movieId,
            theatreId: previous.theatreId,
            slots: previous.slots,
            temporaryPreferences: previous.temporaryPreferences,
          }
        : {}),
    });
  }

  private async recoverableSession(conversationId: string): Promise<BookingSession | null> {
    if (!this.repo.findLatestExpired) return null;
    try {
      return await this.repo.findLatestExpired(conversationId, BOOKING_SESSION_RECOVERY_WINDOW_MS);
    } catch (error) {
      logger.warn(
        `[Server:Booking] booking_session_recovery_failed | conv: ${conversationId} | ${error instanceof Error ? error.message : String(error)}`
      );
      return null;
    }
  }

  /**
   * Remembers preferences that apply to this booking only. Re-stating one refreshes it; the newest
   * `MAX_TEMPORARY_PREFERENCES` are kept. Never touches permanent memory.
   */
  async recordTemporaryPreferences(
    sessionId: string,
    preferences: readonly TemporaryPreferenceInput[]
  ): Promise<BookingSession> {
    const current = await this.repo.findById(sessionId);
    if (!current) throw ApiError.of('BOOKING_SESSION_NOT_FOUND', { message: `Booking session ${sessionId} not found` });
    if (preferences.length === 0) return current;

    const recordedAt = new Date().toISOString();
    const identity = (p: TemporaryPreferenceInput) => `${p.key}|${p.value}|${p.polarity}`;
    const incoming = new Map(preferences.map((p) => [identity(p), { ...p, recordedAt }] as const));
    const kept = current.temporaryPreferences.filter((p) => !incoming.has(identity(p)));
    const merged = [...kept, ...incoming.values()].slice(-MAX_TEMPORARY_PREFERENCES);

    return this.updateSession(sessionId, { temporaryPreferences: merged }, current.version);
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
    this.assertValidWorkingMemory(updates);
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

  /** @throws ApiError 400 when slots, temporary preferences or a pending confirmation are malformed. */
  private assertValidWorkingMemory(updates: BookingSessionUpdates): void {
    const fail = (message: string): never => {
      throw ApiError.of('VALIDATION_FAILED', { message });
    };
    if (updates.slots !== undefined) {
      const parsed = bookingSlotsSchema.safeParse(updates.slots);
      if (!parsed.success) fail(`Invalid booking slots: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
    }
    if (updates.temporaryPreferences !== undefined) {
      for (const preference of updates.temporaryPreferences) {
        if (!temporaryPreferenceSchema.safeParse(preference).success) fail('Invalid temporary preference');
      }
    }
    if (updates.pendingConfirmation) {
      const parsed = pendingConfirmationSchema.safeParse(updates.pendingConfirmation);
      if (!parsed.success) fail(`Invalid pending confirmation: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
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
