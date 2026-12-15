import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { hasSqlState, stripNul } from './chat-sql.js';
import type { ConversationSummaryRecord } from './conversation.types.js';

/** `conversation_summaries_summary_len` CHECK. */
export const MAX_SUMMARY_CHARS = 2000;

type SummaryRow = {
  id: string;
  conversationId: string;
  summary: string;
  summarizedUntilMessageId: string | null;
  version: number;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const COLUMNS = sql.raw(
  `id, conversation_id AS "conversationId", summary, summarized_until_message_id AS "summarizedUntilMessageId", version, created_at AS "createdAt", updated_at AS "updatedAt"`
);

const toRecord = (row: SummaryRow): ConversationSummaryRecord => ({
  ...row,
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

export const conversationSummaryRepository = {
  async getSummary(conversationId: string, executor: DbExecutor = db): Promise<ConversationSummaryRecord | null> {
    if (!isUuid(conversationId)) return null;
    const result = await executor.execute<SummaryRow>(sql`
      SELECT ${COLUMNS} FROM conversation_summaries WHERE conversation_id = ${conversationId}::uuid
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /**
   * Inserts the summary (version 1) or replaces it and increments `version`.
   * The text is truncated to 2000 characters. An unknown `summarizedUntilMessageId` is stored as null.
   */
  async upsertSummary(
    conversationId: string,
    summary: string,
    summarizedUntilMessageId: string | null = null,
    executor: DbExecutor = db
  ): Promise<ConversationSummaryRecord> {
    if (!isUuid(conversationId)) throw ApiError.of('INVALID_ID', { message: 'Invalid conversation id' });
    const until = summarizedUntilMessageId && isUuid(summarizedUntilMessageId) ? summarizedUntilMessageId : null;
    const text = stripNul(summary).slice(0, MAX_SUMMARY_CHARS);
    try {
      const result = await executor.execute<SummaryRow>(sql`
        INSERT INTO conversation_summaries (conversation_id, summary, summarized_until_message_id)
        VALUES (
          ${conversationId}::uuid, ${text},
          (SELECT id FROM messages WHERE id = ${until}::uuid)
        )
        ON CONFLICT (conversation_id) DO UPDATE SET
          summary = EXCLUDED.summary,
          summarized_until_message_id = EXCLUDED.summarized_until_message_id,
          version = conversation_summaries.version + 1,
          updated_at = now()
        RETURNING ${COLUMNS}
      `);
      return toRecord(result.rows[0] as SummaryRow);
    } catch (error) {
      if (hasSqlState(error, '23503')) throw ApiError.of('CONVERSATION_NOT_FOUND');
      throw error;
    }
  },
};
