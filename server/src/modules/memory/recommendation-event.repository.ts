import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState } from '../chat/chat-sql.js';
import {
  recordRecommendationSchema,
  resolveRecommendationSchema,
  type RecommendationEvent,
  type RecordRecommendationInput,
  type ResolveRecommendationInput,
} from './preference-learning.types.js';

type RecommendationRow = Omit<RecommendationEvent, 'createdAt' | 'resolvedAt'> & {
  createdAt: string | Date;
  resolvedAt: string | Date | null;
};

const COLUMNS = sql.raw(`
  id, user_id AS "userId", session_id AS "sessionId", booking_id AS "bookingId", kind,
  available_alternatives AS "availableAlternatives", displayed_alternatives AS "displayedAlternatives",
  recommended_options AS "recommendedOptions", selected_option AS "selectedOption", selection_origin AS "selectionOrigin",
  outcome, policy_version AS "policyVersion", context, created_at AS "createdAt", resolved_at AS "resolvedAt"`);

const toRecommendation = (row: RecommendationRow): RecommendationEvent => ({
  ...row,
  createdAt: toDate(row.createdAt),
  resolvedAt: row.resolvedAt === null ? null : toDate(row.resolvedAt),
});

const optionalUuid = (value: string | null | undefined, label: string): string | null => {
  if (value === null || value === undefined) return null;
  if (!isUuid(value)) throw ApiError.of('INVALID_ID', { message: `Invalid ${label} id` });
  return value;
};

export const recommendationEventRepository = {
  /** Erases a user's recommendation history. Returns the number of rows deleted. */
  async deleteForUser(userId: string, executor: DbExecutor = db): Promise<number> {
    if (!isUuid(userId)) return 0;
    const result = await executor.execute(sql`DELETE FROM recommendation_events WHERE user_id = ${userId}::uuid`);
    return result.rowCount ?? 0;
  },

  /**
   * Logs that a recommendation was shown: the option the agent picked, what else was available and what was displayed
   * (in order). The outcome starts as `pending`.
   * @throws ApiError 400 for invalid input or a session that does not exist.
   */
  async record(input: RecordRecommendationInput, executor: DbExecutor = db): Promise<RecommendationEvent> {
    const parsed = recordRecommendationSchema.safeParse(input);
    if (!parsed.success) {
      throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid recommendation' });
    }
    const p = parsed.data;
    if (!isUuid(p.userId)) throw ApiError.of('INVALID_ID', { message: 'Invalid user id' });
    const id = optionalUuid(p.id, 'recommendation');
    const sessionId = optionalUuid(p.sessionId, 'session');

    try {
      const result = await executor.execute<RecommendationRow>(sql`
        INSERT INTO recommendation_events (
          id, user_id, session_id, kind, available_alternatives, displayed_alternatives, recommended_options,
          policy_version, context
        )
        VALUES (
          COALESCE(${id}::uuid, gen_random_uuid()), ${p.userId}::uuid, ${sessionId}::uuid, ${p.kind}::recommendation_kind,
          ${JSON.stringify(p.availableAlternatives)}::jsonb, ${JSON.stringify(p.displayedAlternatives)}::jsonb,
          ${JSON.stringify(p.recommendedOptions)}::jsonb, ${p.policyVersion}, ${JSON.stringify(p.context)}::jsonb
        )
        RETURNING ${COLUMNS}
      `);
      return toRecommendation(result.rows[0] as RecommendationRow);
    } catch (error) {
      if (hasSqlState(error, '23503')) {
        throw ApiError.of('VALIDATION_FAILED', { message: 'The session of this recommendation does not exist.' });
      }
      throw error;
    }
  },

  /**
   * A recommendation nobody acted on for `olderThanDays` was ignored. Closing it keeps the pending set small and lets
   * later analysis tell "ignored" from "not decided yet". Returns how many were closed.
   */
  async expireStale(olderThanDays: number, executor: DbExecutor = db): Promise<number> {
    if (!Number.isFinite(olderThanDays) || olderThanDays < 1) return 0;
    const result = await executor.execute<{ id: string }>(sql`
      UPDATE recommendation_events
      SET outcome = 'ignored', resolved_at = now()
      WHERE outcome = 'pending' AND created_at < now() - make_interval(days => ${Math.floor(olderThanDays)}::int)
      RETURNING id
    `);
    return result.rows.length;
  },

  async findById(id: string, userId: string, executor: DbExecutor = db): Promise<RecommendationEvent | null> {
    if (!isUuid(id) || !isUuid(userId)) return null;
    const result = await executor.execute<RecommendationRow>(sql`
      SELECT ${COLUMNS} FROM recommendation_events WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
    `);
    const row = result.rows[0];
    return row ? toRecommendation(row) : null;
  },

  /**
   * Records what the user did with a recommendation. Only a `pending` recommendation can be resolved: a second call
   * returns the stored resolution unchanged, so one decision is never counted twice. Null when it does not exist or
   * belongs to another user.
   */
  async resolve(
    id: string,
    userId: string,
    input: ResolveRecommendationInput,
    executor: DbExecutor = db
  ): Promise<RecommendationEvent | null> {
    if (!isUuid(id) || !isUuid(userId)) return null;
    const parsed = resolveRecommendationSchema.safeParse(input);
    if (!parsed.success) {
      throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid resolution' });
    }
    const p = parsed.data;
    const bookingId = optionalUuid(p.bookingId, 'booking');

    try {
      const result = await executor.execute<RecommendationRow>(sql`
        UPDATE recommendation_events
        SET selected_option = ${p.selectedOption === null ? null : JSON.stringify(p.selectedOption)}::jsonb,
            selection_origin = ${p.selectionOrigin}::selection_origin,
            outcome = ${p.outcome}::recommendation_outcome,
            booking_id = ${bookingId}::uuid,
            resolved_at = now()
        WHERE id = ${id}::uuid AND user_id = ${userId}::uuid AND outcome = 'pending'
        RETURNING ${COLUMNS}
      `);
      const row = result.rows[0];
      if (row) return toRecommendation(row);
    } catch (error) {
      if (hasSqlState(error, '23503')) {
        throw ApiError.of('VALIDATION_FAILED', { message: 'The booking of this resolution does not exist.' });
      }
      throw error;
    }
    return recommendationEventRepository.findById(id, userId, executor);
  },

  /** The newest seat recommendation for this show that the user has not answered yet, or null. */
  async findLatestPendingSeat(userId: string, showId: string, executor: DbExecutor = db): Promise<RecommendationEvent | null> {
    if (!isUuid(userId) || !showId) return null;
    const result = await executor.execute<RecommendationRow>(sql`
      SELECT ${COLUMNS} FROM recommendation_events
      WHERE user_id = ${userId}::uuid AND kind = 'seat' AND outcome = 'pending' AND context->>'showId' = ${showId}
      ORDER BY created_at DESC
      LIMIT 1
    `);
    return result.rows[0] ? toRecommendation(result.rows[0]) : null;
  },
};

export type RecommendationEventRepository = typeof recommendationEventRepository;
