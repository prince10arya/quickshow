import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import { jsonb } from './chat-sql.js';
import type {
  BookingSummaryPayload,
  ConversationLookup,
  ConversationRecord,
  CreateConversationInput,
} from './conversation.types.js';

type ConversationRow = {
  id: string;
  userId: string | null;
  draft: BookingSummaryPayload | null;
  isActive: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const COLUMNS = sql.raw(
  `id, user_id AS "userId", draft, is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"`
);

const toRecord = (row: ConversationRow): ConversationRecord => ({
  id: row.id,
  userId: row.userId,
  draft: row.draft,
  isActive: row.isActive,
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

/** Owner scope: a user only sees their own conversations, a guest only guest (user_id IS NULL) ones. */
const ownerClause = (userId: string | null) =>
  userId && isUuid(userId) ? sql`user_id = ${userId}::uuid` : sql`user_id IS NULL`;

export const conversationRepository = {
  async create(input: CreateConversationInput = {}, executor: DbExecutor = db): Promise<ConversationRecord> {
    const userId = input.userId ?? null;
    if (userId !== null && !isUuid(userId)) throw ApiError.of('INVALID_ID', { message: 'Invalid user id' });
    const result = await executor.execute<ConversationRow>(sql`
      INSERT INTO conversations (user_id, is_active)
      VALUES (${userId}::uuid, ${input.isActive ?? true})
      RETURNING ${COLUMNS}
    `);
    return toRecord(result.rows[0] as ConversationRow);
  },

  async findById(id: string, executor: DbExecutor = db): Promise<ConversationRecord | null> {
    if (!isUuid(id)) return null;
    const result = await executor.execute<ConversationRow>(sql`
      SELECT ${COLUMNS} FROM conversations WHERE id = ${id}::uuid
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Active conversation by id, scoped to its owner (guests only reach guest conversations). */
  async findActiveById(
    id: string,
    userId: string | null,
    executor: DbExecutor = db
  ): Promise<ConversationRecord | null> {
    if (!isUuid(id)) return null;
    const result = await executor.execute<ConversationRow>(sql`
      SELECT ${COLUMNS}
      FROM conversations
      WHERE id = ${id}::uuid AND is_active = true AND ${ownerClause(userId)}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /** Most recently updated active conversation of a signed-in user. */
  async findLatestActiveByUser(userId: string, executor: DbExecutor = db): Promise<ConversationRecord | null> {
    if (!isUuid(userId)) return null;
    const result = await executor.execute<ConversationRow>(sql`
      SELECT ${COLUMNS}
      FROM conversations
      WHERE user_id = ${userId}::uuid AND is_active = true
      ORDER BY updated_at DESC
      LIMIT 1
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },

  /**
   * The lookup used by GET /conversation and by the chat turn:
   * explicit id (owner-scoped) when it is a valid uuid, otherwise the signed-in user's latest active one.
   */
  async findForLookup(lookup: ConversationLookup, executor: DbExecutor = db): Promise<ConversationRecord | null> {
    if (lookup.conversationId && isUuid(lookup.conversationId)) {
      return conversationRepository.findActiveById(lookup.conversationId, lookup.userId, executor);
    }
    if (lookup.userId) return conversationRepository.findLatestActiveByUser(lookup.userId, executor);
    return null;
  },

  /** Marks every active conversation of the user inactive. Returns how many changed. */
  async deactivateAllForUser(userId: string, executor: DbExecutor = db): Promise<number> {
    if (!isUuid(userId)) return 0;
    const result = await executor.execute<{ id: string }>(sql`
      UPDATE conversations
      SET is_active = false, updated_at = now()
      WHERE user_id = ${userId}::uuid AND is_active = true
      RETURNING id
    `);
    return result.rows.length;
  },

  /** Replaces the booking draft (null clears it) and bumps `updated_at`. */
  async setDraft(
    id: string,
    draft: BookingSummaryPayload | null,
    executor: DbExecutor = db
  ): Promise<ConversationRecord | null> {
    if (!isUuid(id)) return null;
    const result = await executor.execute<ConversationRow>(sql`
      UPDATE conversations
      SET draft = ${jsonb(draft)}, updated_at = now()
      WHERE id = ${id}::uuid
      RETURNING ${COLUMNS}
    `);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  },
};
