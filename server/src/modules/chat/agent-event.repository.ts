import { sql, type SQL } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState, jsonb, nextCreatedAt } from './chat-sql.js';
import {
  AGENT_EVENT_STATUS,
  type AgentEventRecord,
  type AgentEventStatus,
  type AgentEventType,
  type AgentEventUpdate,
  type CreateAgentEventInput,
  type JsonObject,
} from './conversation.types.js';

type EventRow = {
  id: string;
  conversationId: string;
  messageId: string | null;
  type: AgentEventType;
  toolName: string | null;
  status: AgentEventStatus;
  message: string | null;
  metadata: JsonObject | null;
  startedAt: string | Date | null;
  completedAt: string | Date | null;
  durationMs: number | null;
  createdAt: string | Date;
};

const COLUMNS = sql.raw(
  `id, conversation_id AS "conversationId", message_id AS "messageId", type, tool_name AS "toolName", status, message, metadata, started_at AS "startedAt", completed_at AS "completedAt", duration_ms AS "durationMs", created_at AS "createdAt"`
);

const dateOrNull = (value: string | Date | null): Date | null => (value === null ? null : toDate(value));

const toRecord = (row: EventRow): AgentEventRecord => ({
  id: row.id,
  conversationId: row.conversationId,
  messageId: row.messageId,
  type: row.type,
  toolName: row.toolName,
  status: row.status,
  message: row.message,
  metadata: row.metadata ?? {},
  startedAt: dateOrNull(row.startedAt),
  completedAt: dateOrNull(row.completedAt),
  durationMs: row.durationMs,
  createdAt: toDate(row.createdAt),
});

export const agentEventRepository = {
  /**
   * @throws ApiError 400 for a malformed conversation id, 404 when the conversation does not exist.
   */
  async createEvent(data: CreateAgentEventInput, executor: DbExecutor = db): Promise<AgentEventRecord> {
    if (!isUuid(data.conversationId)) throw ApiError.of('INVALID_ID', { message: 'Invalid conversation id' });
    const messageId = data.messageId && isUuid(data.messageId) ? data.messageId : null;
    try {
      const result = await executor.execute<EventRow>(sql`
        INSERT INTO agent_events (
          conversation_id, message_id, type, tool_name, status, message, metadata,
          started_at, completed_at, duration_ms, created_at
        )
        SELECT
          ${data.conversationId}::uuid,
          (SELECT id FROM messages WHERE id = ${messageId}::uuid),
          ${data.type}::agent_event_type,
          ${data.toolName ?? null}::text,
          ${data.status ?? AGENT_EVENT_STATUS.PENDING}::agent_event_status,
          ${data.message ?? null}::text,
          ${jsonb(data.metadata ?? {})},
          ${data.startedAt === undefined ? new Date() : data.startedAt}::timestamptz,
          ${data.completedAt ?? null}::timestamptz,
          ${typeof data.durationMs === 'number' ? Math.round(data.durationMs) : null}::int,
          ${nextCreatedAt('agent_events', data.conversationId)}
        RETURNING ${COLUMNS}
      `);
      return toRecord(result.rows[0] as EventRow);
    } catch (error) {
      if (hasSqlState(error, '23503')) throw ApiError.of('CONVERSATION_NOT_FOUND');
      throw error;
    }
  },

  /** Partial update (e.g. mark success/error with a duration). Returns null when the event does not exist. */
  async updateEvent(
    eventId: string,
    updates: AgentEventUpdate,
    executor: DbExecutor = db
  ): Promise<AgentEventRecord | null> {
    if (!isUuid(eventId)) return null;
    const assignments: SQL[] = [];
    if (updates.status !== undefined) assignments.push(sql`status = ${updates.status}::agent_event_status`);
    if (updates.message !== undefined) assignments.push(sql`message = ${updates.message}`);
    if (updates.metadata !== undefined) assignments.push(sql`metadata = ${jsonb(updates.metadata)}`);
    if (updates.completedAt !== undefined) assignments.push(sql`completed_at = ${updates.completedAt}`);
    if (updates.durationMs !== undefined) {
      assignments.push(
        sql`duration_ms = ${updates.durationMs === null ? null : Math.round(updates.durationMs)}`
      );
    }
    if (updates.messageId !== undefined) {
      const messageId = updates.messageId && isUuid(updates.messageId) ? updates.messageId : null;
      assignments.push(sql`message_id = (SELECT id FROM messages WHERE id = ${messageId}::uuid)`);
    }
    if (assignments.length === 0) return agentEventRepository.findById(eventId, executor);

    const result = await executor.execute<EventRow>(sql`
      UPDATE agent_events
      SET ${sql.join(assignments, sql`, `)}
      WHERE id = ${eventId}::uuid
      RETURNING ${COLUMNS}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  async findById(id: string, executor: DbExecutor = db): Promise<AgentEventRecord | null> {
    if (!isUuid(id)) return null;
    const result = await executor.execute<EventRow>(sql`SELECT ${COLUMNS} FROM agent_events WHERE id = ${id}::uuid`);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Events of a conversation in chronological order. */
  async findByConversation(
    conversationId: string,
    limit = 50,
    executor: DbExecutor = db
  ): Promise<AgentEventRecord[]> {
    if (!isUuid(conversationId)) return [];
    const result = await executor.execute<EventRow>(sql`
      SELECT ${COLUMNS}
      FROM agent_events
      WHERE conversation_id = ${conversationId}::uuid
      ORDER BY created_at ASC, id ASC
      LIMIT ${Math.max(1, Math.floor(limit))}
    `);
    return result.rows.map(toRecord);
  },
};
