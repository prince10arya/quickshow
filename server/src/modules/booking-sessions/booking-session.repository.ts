import { sql, type SQL } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState, toTextArrayLiteral } from '../chat/chat-sql.js';
import {
  BOOKING_SESSION_STATUS,
  BOOKING_SESSION_TTL_MS,
  DEFAULT_THEATRE_ID,
  type BookingSession,
  type BookingSessionStatus,
  type BookingSessionUpdates,
  type BookingSlots,
  type CreateBookingSessionInput,
  type PendingConfirmation,
  type TemporaryPreference,
} from './booking-session.types.js';

type SessionRow = {
  id: string;
  userId: string | null;
  conversationId: string;
  movieId: string | null;
  movieTitle: string | null;
  showId: string | null;
  theatreId: string;
  seatCount: number;
  selectedSeats: string[];
  status: BookingSessionStatus;
  version: number;
  slots: BookingSlots | null;
  temporaryPreferences: TemporaryPreference[] | null;
  pendingConfirmation: PendingConfirmation | null;
  expiresAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
};

/** Column list of a statement's RETURNING / a CTE named `s`. Static text only. */
const RETURNING = sql.raw(
  'id, user_id, conversation_id, movie_id, show_id, theatre_id, seat_count, selected_seats, status, version, slots, temporary_preferences, pending_confirmation, expires_at, created_at, updated_at'
);

/** Selects the session columns (camelCase) plus the joined movie title from a CTE aliased `s`. */
const SELECT_FROM_CTE = sql.raw(`
  SELECT s.id, s.user_id AS "userId", s.conversation_id AS "conversationId", s.movie_id AS "movieId",
         m.title AS "movieTitle", s.show_id AS "showId", s.theatre_id AS "theatreId", s.seat_count AS "seatCount",
         s.selected_seats AS "selectedSeats", s.status, s.version, s.slots, s.temporary_preferences AS "temporaryPreferences",
         s.pending_confirmation AS "pendingConfirmation", s.expires_at AS "expiresAt",
         s.created_at AS "createdAt", s.updated_at AS "updatedAt"
  FROM s LEFT JOIN movies m ON m.id = s.movie_id`);

const TERMINAL_SQL = sql`('confirmed', 'cancelled', 'expired')`;

const toSession = (row: SessionRow): BookingSession => ({
  ...row,
  selectedSeats: row.selectedSeats ?? [],
  slots: row.slots ?? {},
  temporaryPreferences: row.temporaryPreferences ?? [],
  pendingConfirmation: row.pendingConfirmation ?? null,
  expiresAt: row.expiresAt === null ? null : toDate(row.expiresAt),
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

/** movie_id must reference `movies` (FK); an unknown id becomes NULL instead of failing the chat turn. */
const movieRef = (movieId: string | null): SQL => sql`(SELECT id FROM movies WHERE id = ${movieId})`;
/** show_id must be an existing show uuid; anything else becomes NULL. */
const showRef = (showId: string | null): SQL =>
  sql`(SELECT id FROM shows WHERE id = ${showId && isUuid(showId) ? showId : null}::uuid)`;

export const bookingSessionRepository = {
  /**
   * The newest non-terminal session of a conversation, or null.
   * An overdue session (expires_at <= now) is first flipped to `expired` (version bumped) and not returned.
   */
  async findActiveByConversation(conversationId: string, executor: DbExecutor = db): Promise<BookingSession | null> {
    if (!isUuid(conversationId)) return null;
    await executor.execute(sql`
      UPDATE booking_sessions
      SET status = 'expired', version = version + 1, updated_at = now()
      WHERE conversation_id = ${conversationId}::uuid
        AND status NOT IN ${TERMINAL_SQL}
        AND expires_at IS NOT NULL AND expires_at <= now()
    `);
    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (
        SELECT ${RETURNING} FROM booking_sessions
        WHERE conversation_id = ${conversationId}::uuid AND status NOT IN ${TERMINAL_SQL}
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
      )
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    return row ? toSession(row) : null;
  },

  /**
   * The conversation's most recently expired session whose expiry is within `withinMs`, or null.
   * Used to carry the user's working memory over to the session that replaces it.
   */
  async findLatestExpired(
    conversationId: string,
    withinMs: number,
    executor: DbExecutor = db
  ): Promise<BookingSession | null> {
    if (!isUuid(conversationId)) return null;
    const since = new Date(Date.now() - withinMs);
    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (
        SELECT ${RETURNING} FROM booking_sessions
        WHERE conversation_id = ${conversationId}::uuid AND status = 'expired' AND expires_at >= ${since}
        ORDER BY expires_at DESC
        LIMIT 1
      )
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    return row ? toSession(row) : null;
  },

  /** The user's most recently touched session for this show (any status), or null. Links a finished booking back to its chat. */
  async findLatestForShow(userId: string, showId: string, executor: DbExecutor = db): Promise<BookingSession | null> {
    if (!isUuid(userId) || !isUuid(showId)) return null;
    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (
        SELECT ${RETURNING} FROM booking_sessions
        WHERE user_id = ${userId}::uuid AND show_id = ${showId}::uuid
        ORDER BY updated_at DESC
        LIMIT 1
      )
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    return row ? toSession(row) : null;
  },

  async findById(sessionId: string, executor: DbExecutor = db): Promise<BookingSession | null> {
    if (!isUuid(sessionId)) return null;
    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (SELECT ${RETURNING} FROM booking_sessions WHERE id = ${sessionId}::uuid)
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    return row ? toSession(row) : null;
  },

  /**
   * Creates a session at version 1 (default expiry: 15 minutes).
   * @throws ApiError 400 for malformed ids, 404 when the conversation does not exist.
   */
  async create(data: CreateBookingSessionInput, executor: DbExecutor = db): Promise<BookingSession> {
    if (!isUuid(data.conversationId)) throw ApiError.of('INVALID_ID', { message: 'Invalid conversation id' });
    const userId = data.userId ?? null;
    if (userId !== null && !isUuid(userId)) throw ApiError.of('INVALID_ID', { message: 'Invalid user id' });
    const expiresAt = data.expiresAt === undefined ? new Date(Date.now() + BOOKING_SESSION_TTL_MS) : data.expiresAt;
    const selectedSeats = [...(data.selectedSeats ?? [])];
    try {
      const result = await executor.execute<SessionRow>(sql`
        WITH s AS (
          INSERT INTO booking_sessions (
            user_id, conversation_id, movie_id, show_id, theatre_id, seat_count, selected_seats, status, version,
            slots, temporary_preferences, pending_confirmation, expires_at
          )
          VALUES (
            ${userId}::uuid, ${data.conversationId}::uuid, ${movieRef(data.movieId ?? null)}, ${showRef(data.showId ?? null)},
            ${data.theatreId ?? DEFAULT_THEATRE_ID}, ${data.seatCount ?? selectedSeats.length},
            ${toTextArrayLiteral(selectedSeats)}::text[], ${data.status ?? BOOKING_SESSION_STATUS.BROWSING}::booking_session_status, 1,
            ${JSON.stringify(data.slots ?? {})}::jsonb, ${JSON.stringify(data.temporaryPreferences ?? [])}::jsonb,
            ${data.pendingConfirmation ? JSON.stringify(data.pendingConfirmation) : null}::jsonb, ${expiresAt}
          )
          RETURNING ${RETURNING}
        )
        ${SELECT_FROM_CTE}
      `);
      return toSession(result.rows[0] as SessionRow);
    } catch (error) {
      if (hasSqlState(error, '23503')) throw ApiError.of('CONVERSATION_NOT_FOUND');
      throw error;
    }
  },

  /**
   * Optimistic-locking update: `UPDATE ... WHERE id = $1 AND version = $expected RETURNING`, version + 1.
   * @throws ApiError 404 when the session does not exist, 409 when `expectedVersion` is stale.
   */
  async updateWithVersion(
    sessionId: string,
    expectedVersion: number,
    updates: BookingSessionUpdates,
    executor: DbExecutor = db
  ): Promise<BookingSession> {
    if (!isUuid(sessionId)) throw ApiError.of('BOOKING_SESSION_NOT_FOUND', { message: `Booking session ${sessionId} not found.` });

    const assignments: SQL[] = [sql`version = version + 1`, sql`updated_at = now()`];
    if (updates.movieId !== undefined) assignments.push(sql`movie_id = ${movieRef(updates.movieId)}`);
    if (updates.showId !== undefined) assignments.push(sql`show_id = ${showRef(updates.showId)}`);
    if (updates.theatreId !== undefined) assignments.push(sql`theatre_id = ${updates.theatreId}`);
    if (updates.seatCount !== undefined) assignments.push(sql`seat_count = ${updates.seatCount}`);
    if (updates.selectedSeats !== undefined) {
      assignments.push(sql`selected_seats = ${toTextArrayLiteral(updates.selectedSeats)}::text[]`);
    }
    if (updates.status !== undefined) assignments.push(sql`status = ${updates.status}::booking_session_status`);
    // Partial merge; `null` values are stripped so they clear the slot.
    if (updates.slots !== undefined) {
      assignments.push(sql`slots = jsonb_strip_nulls(slots || ${JSON.stringify(updates.slots)}::jsonb)`);
    }
    if (updates.temporaryPreferences !== undefined) {
      assignments.push(sql`temporary_preferences = ${JSON.stringify(updates.temporaryPreferences)}::jsonb`);
    }
    if (updates.pendingConfirmation !== undefined) {
      assignments.push(
        sql`pending_confirmation = ${updates.pendingConfirmation ? JSON.stringify(updates.pendingConfirmation) : null}::jsonb`
      );
    }
    if (updates.expiresAt !== undefined) assignments.push(sql`expires_at = ${updates.expiresAt}`);

    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (
        UPDATE booking_sessions
        SET ${sql.join(assignments, sql`, `)}
        WHERE id = ${sessionId}::uuid AND version = ${expectedVersion}
        RETURNING ${RETURNING}
      )
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    if (row) return toSession(row);

    const current = await bookingSessionRepository.findById(sessionId, executor);
    if (!current) throw ApiError.of('BOOKING_SESSION_NOT_FOUND', { message: `Booking session ${sessionId} not found.` });
    throw ApiError.of('BOOKING_SESSION_CONFLICT', {
      message: `Optimistic concurrency conflict on booking session ${sessionId}. Expected version ${expectedVersion}, but found version ${current.version}.`,
    });
  },

  /** Forces a session to `cancelled` (default) or `expired`, bumping the version. Null when not found. */
  async terminateSession(
    sessionId: string,
    status: 'cancelled' | 'expired' = BOOKING_SESSION_STATUS.CANCELLED,
    executor: DbExecutor = db
  ): Promise<BookingSession | null> {
    if (!isUuid(sessionId)) return null;
    const result = await executor.execute<SessionRow>(sql`
      WITH s AS (
        UPDATE booking_sessions
        SET status = ${status}::booking_session_status, version = version + 1, updated_at = now()
        WHERE id = ${sessionId}::uuid
        RETURNING ${RETURNING}
      )
      ${SELECT_FROM_CTE}
    `);
    const row = result.rows[0];
    return row ? toSession(row) : null;
  },

  /**
   * Replaces the Mongo TTL index: flips every overdue non-terminal session to `expired`.
   * Returns how many were expired. NOT scheduled anywhere yet (see report).
   */
  async expireStale(executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ id: string }>(sql`
      UPDATE booking_sessions
      SET status = 'expired', version = version + 1, updated_at = now()
      WHERE status NOT IN ${TERMINAL_SQL}
        AND expires_at IS NOT NULL AND expires_at <= now()
      RETURNING id
    `);
    return result.rows.length;
  },
};
