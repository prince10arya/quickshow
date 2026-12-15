import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState, jsonb, nextCreatedAt, stripNul } from './chat-sql.js';
import type {
  BookingSummaryPayload,
  ChatMessage,
  ChatWidget,
  CreateMessageInput,
  MessageRole,
  RecentMessagesOptions,
} from './conversation.types.js';

/** `messages_content_len` CHECK. */
export const MAX_MESSAGE_CHARS = 4000;

type MessageRow = {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string | null;
  widgets: ChatWidget[] | null;
  bookingSummary: BookingSummaryPayload | null;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const COLUMNS = sql.raw(
  `id, conversation_id AS "conversationId", role, content, widgets, booking_summary AS "bookingSummary", created_at AS "createdAt", updated_at AS "updatedAt"`
);

const RAW_COLUMNS = sql.raw(
  'id, conversation_id, role, content, widgets, booking_summary, created_at, updated_at'
);

const toMessage = (row: MessageRow): ChatMessage => ({
  id: row.id,
  conversationId: row.conversationId,
  role: row.role,
  content: row.content ?? '',
  widgets: Array.isArray(row.widgets) ? row.widgets : [],
  bookingSummary: row.bookingSummary,
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

const clampLimit = (limit: number | undefined, fallback: number): number =>
  Math.max(1, Math.min(Number.isFinite(limit) && limit ? Math.floor(limit) : fallback, 100));

export const messageRepository = {
  /**
   * Persists a message. Content is truncated to 4000 characters (DB constraint) instead of failing the chat turn.
   * @throws ApiError 400 for a malformed conversation id, 404 when the conversation does not exist.
   */
  async createMessage(data: CreateMessageInput, executor: DbExecutor = db): Promise<ChatMessage> {
    if (!isUuid(data.conversationId)) throw ApiError.of('INVALID_ID', { message: 'Invalid conversation id' });
    const content = stripNul(data.content ?? '').slice(0, MAX_MESSAGE_CHARS);
    const widgets = Array.isArray(data.widgets) ? data.widgets : [];
    // created_at is the only ordering key, so make it strictly increasing per conversation: clock_timestamp()
    // (not now(), which is frozen inside a transaction) bumped past the newest existing message.
    try {
      const result = await executor.execute<MessageRow>(sql`
        INSERT INTO messages (conversation_id, role, content, widgets, booking_summary, created_at, updated_at)
        SELECT ${data.conversationId}::uuid, ${data.role}::message_role, ${content}::text, ${jsonb(widgets)},
               ${jsonb(data.bookingSummary ?? null)}, ts.value, ts.value
        FROM (SELECT ${nextCreatedAt('messages', data.conversationId)} AS value) ts
        RETURNING ${COLUMNS}
      `);
      return toMessage(result.rows[0] as MessageRow);
    } catch (error) {
      if (hasSqlState(error, '23503')) throw ApiError.of('CONVERSATION_NOT_FOUND');
      throw error;
    }
  },

  async findById(id: string, executor: DbExecutor = db): Promise<ChatMessage | null> {
    if (!isUuid(id)) return null;
    const result = await executor.execute<MessageRow>(sql`SELECT ${COLUMNS} FROM messages WHERE id = ${id}::uuid`);
    const row = result.rows[0];
    return row ? toMessage(row) : null;
  },

  /** Latest `limit` messages of a conversation in chronological order (oldest -> newest). */
  async getRecentMessages(
    conversationId: string,
    options: RecentMessagesOptions = {},
    executor: DbExecutor = db
  ): Promise<ChatMessage[]> {
    if (!isUuid(conversationId)) return [];
    const limit = clampLimit(options.limit, 20);
    const result = await executor.execute<MessageRow>(sql`
      SELECT ${COLUMNS} FROM (
        SELECT ${RAW_COLUMNS} FROM messages
        WHERE conversation_id = ${conversationId}::uuid
        ORDER BY created_at DESC, id DESC
        LIMIT ${limit}
      ) latest
      ORDER BY created_at ASC, id ASC
    `);
    const chronological = result.rows.map(toMessage);

    if (typeof options.maxTokens === 'number' && options.maxTokens > 0) {
      const maxChars = options.maxTokens * 4;
      let accumulated = 0;
      const trimmed: ChatMessage[] = [];
      for (let i = chronological.length - 1; i >= 0; i -= 1) {
        const message = chronological[i] as ChatMessage;
        if (accumulated + message.content.length > maxChars && trimmed.length > 0) break;
        accumulated += message.content.length;
        trimmed.unshift(message);
      }
      return trimmed;
    }
    return chronological;
  },

  /** Messages created after `afterMessageId` (all messages when null/unknown), oldest first. Used for summarization. */
  async getMessagesAfter(
    conversationId: string,
    afterMessageId: string | null = null,
    limit = 50,
    executor: DbExecutor = db
  ): Promise<ChatMessage[]> {
    if (!isUuid(conversationId)) return [];
    const after = afterMessageId && isUuid(afterMessageId) ? afterMessageId : null;
    const result = await executor.execute<MessageRow>(sql`
      SELECT ${COLUMNS}
      FROM messages
      WHERE conversation_id = ${conversationId}::uuid
        AND created_at > COALESCE(
          (SELECT created_at FROM messages WHERE id = ${after}::uuid),
          '-infinity'::timestamptz
        )
      ORDER BY created_at ASC, id ASC
      LIMIT ${Math.max(1, Math.floor(limit))}
    `);
    return result.rows.map(toMessage);
  },

  async countByConversation(conversationId: string, executor: DbExecutor = db): Promise<number> {
    if (!isUuid(conversationId)) return 0;
    const result = await executor.execute<{ total: number }>(sql`
      SELECT COUNT(*)::int AS total FROM messages WHERE conversation_id = ${conversationId}::uuid
    `);
    return result.rows[0]?.total ?? 0;
  },
};
