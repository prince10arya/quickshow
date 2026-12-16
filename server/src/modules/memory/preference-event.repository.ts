import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState } from '../chat/chat-sql.js';
import { DEFAULT_EVIDENCE_WEIGHTS } from './preference-learning.config.js';
import {
  recordPreferenceEventSchema,
  type PreferenceEvent,
  type RecordPreferenceEventInput,
  type RecordPreferenceEventResult,
} from './preference-learning.types.js';

type EventRow = Omit<PreferenceEvent, 'occurredAt' | 'createdAt'> & {
  occurredAt: string | Date;
  createdAt: string | Date;
};

const COLUMNS = sql.raw(`
  id, user_id AS "userId", session_id AS "sessionId", booking_id AS "bookingId", recommendation_id AS "recommendationId",
  event_type AS "eventType", key, value, evidence_source AS "evidenceSource", scope, polarity, base_weight AS "baseWeight",
  context, idempotency_key AS "idempotencyKey", occurred_at AS "occurredAt", created_at AS "createdAt"`);

const toEvent = (row: EventRow): PreferenceEvent => ({
  ...row,
  occurredAt: toDate(row.occurredAt),
  createdAt: toDate(row.createdAt),
});

const optionalUuid = (value: string | null | undefined, label: string): string | null => {
  if (value === null || value === undefined) return null;
  if (!isUuid(value)) throw ApiError.of('INVALID_ID', { message: `Invalid ${label} id` });
  return value;
};

/**
 * Builds a stable idempotency key from the facts that identify one observation. The same facts always give the same key,
 * so a retried request or a repeated booking confirmation cannot add evidence twice.
 */
export const buildIdempotencyKey = (...parts: ReadonlyArray<string | number | null | undefined>): string =>
  createHash('sha256')
    .update(parts.map((part) => (part === null || part === undefined ? '' : String(part))).join('|'))
    .digest('hex');

/** What the user said or corrected, as opposed to what they did. */
const STATEMENT_EVENT_TYPES = ['preference_stated', 'preference_corrected', 'temporary_override'] as const;

export const preferenceEventRepository = {
  /**
   * Erases a user's evidence. `behaviour` removes what they did (bookings, choices, searches) and keeps what they said,
   * `all` removes everything. Returns the number of events deleted.
   */
  async deleteForUser(userId: string, scope: 'behaviour' | 'all', executor: DbExecutor = db): Promise<number> {
    if (!isUuid(userId)) return 0;
    const only = scope === 'all' ? sql`` : sql`AND event_type NOT IN (${sql.join(STATEMENT_EVENT_TYPES.map((t) => sql`${t}`), sql`, `)})`;
    const result = await executor.execute(sql`DELETE FROM preference_events WHERE user_id = ${userId}::uuid ${only}`);
    return result.rowCount ?? 0;
  },

  /**
   * Appends one evidence event. A second call with the same (user, idempotency key) writes nothing and returns the
   * stored event with `created: false`. Events are never updated afterwards.
   * @throws ApiError 400 for invalid input or ids that do not exist.
   */
  async record(input: RecordPreferenceEventInput, executor: DbExecutor = db): Promise<RecordPreferenceEventResult> {
    const parsed = recordPreferenceEventSchema.safeParse(input);
    if (!parsed.success) {
      throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid preference event' });
    }
    const p = parsed.data;
    if (!isUuid(p.userId)) throw ApiError.of('INVALID_ID', { message: 'Invalid user id' });

    const sessionId = optionalUuid(p.sessionId, 'session');
    const bookingId = optionalUuid(p.bookingId, 'booking');
    const recommendationId = optionalUuid(p.recommendationId, 'recommendation');
    const baseWeight = p.baseWeight ?? DEFAULT_EVIDENCE_WEIGHTS[p.evidenceSource];

    try {
      const inserted = await executor.execute<EventRow>(sql`
        INSERT INTO preference_events (
          user_id, session_id, booking_id, recommendation_id, event_type, key, value, evidence_source, scope, polarity,
          base_weight, context, idempotency_key, occurred_at
        )
        VALUES (
          ${p.userId}::uuid, ${sessionId}::uuid, ${bookingId}::uuid, ${recommendationId}::uuid, ${p.eventType}::preference_event_type,
          ${p.key}, ${JSON.stringify(p.value)}::jsonb, ${p.evidenceSource}::evidence_source, ${p.scope}::preference_scope,
          ${p.polarity}::preference_polarity, ${baseWeight}, ${JSON.stringify(p.context)}::jsonb, ${p.idempotencyKey},
          COALESCE(${p.occurredAt ?? null}::timestamptz, now())
        )
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
        RETURNING ${COLUMNS}
      `);
      const row = inserted.rows[0];
      if (row) return { event: toEvent(row), created: true };
    } catch (error) {
      if (hasSqlState(error, '23503')) {
        throw ApiError.of('VALIDATION_FAILED', {
          message: 'The session, booking or recommendation of this event does not exist.',
        });
      }
      throw error;
    }

    const existing = await executor.execute<EventRow>(sql`
      SELECT ${COLUMNS} FROM preference_events
      WHERE user_id = ${p.userId}::uuid AND idempotency_key = ${p.idempotencyKey}
    `);
    return { event: toEvent(existing.rows[0] as EventRow), created: false };
  },

  /** A user's events, newest first. Optionally narrowed to one preference key. */
  async listByUser(
    userId: string,
    { key, limit = 200 }: { key?: string; limit?: number } = {},
    executor: DbExecutor = db
  ): Promise<PreferenceEvent[]> {
    if (!isUuid(userId)) return [];
    const bounded = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000);
    const result = await executor.execute<EventRow>(sql`
      SELECT ${COLUMNS} FROM preference_events
      WHERE user_id = ${userId}::uuid ${key ? sql`AND key = ${key}` : sql``}
      ORDER BY occurred_at DESC, created_at DESC
      LIMIT ${bounded}
    `);
    return result.rows.map(toEvent);
  },
};

export type PreferenceEventRepository = typeof preferenceEventRepository;
