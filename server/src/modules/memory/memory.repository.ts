import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate, toVectorLiteral } from '../../utils/pg-values.js';
import {
  createMemorySchema,
  updateMemorySchema,
  type CreateMemoryInput,
  type DataSource,
  type FindMemoriesOptions,
  type Memory,
  type MemoryType,
  type ScoredMemory,
  type UpdateMemoryInput,
} from './memory.types.js';

export type MemoryRow = {
  _id: string;
  userId: string;
  conversationId: string | null;
  type: MemoryType;
  content: string;
  source: DataSource;
  sourceMessageId: string | null;
  confidence: number;
  importance: number;
  metadata: Record<string, unknown>;
  createdAt: string | Date;
  updatedAt: string | Date;
};

/** Everything except the (large) embedding vector. */
export const MEMORY_COLUMNS = sql.raw(`
  id AS "_id", user_id AS "userId", conversation_id AS "conversationId", type, content, source,
  source_message_id AS "sourceMessageId", confidence, importance, metadata,
  created_at AS "createdAt", updated_at AS "updatedAt"`);

export const toMemory = (row: MemoryRow): Memory => ({
  ...row,
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

export const toScoredMemory = (row: MemoryRow & { score: number | string }): ScoredMemory => ({
  ...toMemory(row),
  score: Number(row.score),
});

const embeddingParam = (embedding: readonly number[] | null | undefined) =>
  embedding ? sql`${toVectorLiteral(embedding)}::vector` : sql`NULL::vector`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export const clampLimit = (limit: number | undefined, fallback: number) =>
  Math.max(1, Math.min(limit || fallback, 50));

export const memoryRepository = {
  /** Create a memory record strictly tied to userId. */
  async create(data: CreateMemoryInput, executor: DbExecutor = db): Promise<Memory> {
    const parsed = createMemorySchema.safeParse(data);
    if (!parsed.success) throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid memory' });
    const m = parsed.data;

    const result = await executor.execute<MemoryRow>(sql`
      INSERT INTO memories
        (user_id, conversation_id, type, content, source, source_message_id, confidence, importance, embedding, metadata)
      VALUES (
        ${m.userId}::uuid, ${m.conversationId ?? null}::uuid, ${m.type}::memory_type, ${m.content},
        ${m.source}::data_source, ${m.sourceMessageId ?? null}::uuid, ${m.confidence}, ${m.importance},
        ${embeddingParam(m.embedding)}, ${JSON.stringify(m.metadata)}::jsonb
      )
      RETURNING ${MEMORY_COLUMNS}
    `);
    return toMemory(result.rows[0] as MemoryRow);
  },

  /**
   * Insert a memory unless the same user already has one with the same type and content; in that case the existing row is
   * refreshed (higher confidence/importance wins, a new embedding replaces a missing one, updated_at is bumped).
   * Best effort: there is no unique index on content, so two truly concurrent calls could still insert twice.
   */
  async upsertByContent(data: CreateMemoryInput, executor: DbExecutor = db): Promise<Memory> {
    const parsed = createMemorySchema.safeParse(data);
    if (!parsed.success) throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid memory' });
    const m = parsed.data;

    const updated = await executor.execute<MemoryRow>(sql`
      UPDATE memories SET
        confidence = GREATEST(confidence, ${m.confidence}),
        importance = GREATEST(importance, ${m.importance}),
        embedding = COALESCE(${embeddingParam(m.embedding)}, embedding),
        updated_at = now()
      WHERE id = (
        SELECT id FROM memories
        WHERE user_id = ${m.userId}::uuid AND type = ${m.type}::memory_type AND content = ${m.content}
        ORDER BY created_at ASC
        LIMIT 1
      )
      RETURNING ${MEMORY_COLUMNS}
    `);
    if (updated.rows[0]) return toMemory(updated.rows[0]);
    return memoryRepository.create(m, executor);
  },

  async findById(memoryId: string, userId: string, executor: DbExecutor = db): Promise<Memory | null> {
    if (!memoryId || !userId) return null;
    const result = await executor.execute<MemoryRow>(sql`
      SELECT ${MEMORY_COLUMNS} FROM memories
      WHERE id = ${memoryId}::uuid AND user_id = ${userId}::uuid
    `);
    return result.rows[0] ? toMemory(result.rows[0]) : null;
  },

  /** Partial update strictly scoped to userId. Returns null when the memory does not exist for that user. */
  async update(
    memoryId: string,
    userId: string,
    patch: UpdateMemoryInput,
    executor: DbExecutor = db
  ): Promise<Memory | null> {
    if (!memoryId || !userId) return null;
    const parsed = updateMemorySchema.safeParse(patch);
    if (!parsed.success) throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid memory update' });
    const p = parsed.data;

    const result = await executor.execute<MemoryRow>(sql`
      UPDATE memories SET
        content = COALESCE(${p.content ?? null}, content),
        type = COALESCE(${p.type ?? null}::memory_type, type),
        confidence = COALESCE(${p.confidence ?? null}::real, confidence),
        importance = COALESCE(${p.importance ?? null}::real, importance),
        embedding = ${p.embedding === undefined ? sql`embedding` : embeddingParam(p.embedding)},
        metadata = COALESCE(${p.metadata ? JSON.stringify(p.metadata) : null}::jsonb, metadata),
        updated_at = now()
      WHERE id = ${memoryId}::uuid AND user_id = ${userId}::uuid
      RETURNING ${MEMORY_COLUMNS}
    `);
    return result.rows[0] ? toMemory(result.rows[0]) : null;
  },

  /** Find memories strictly scoped to a userId, most important first, then newest. */
  async findByUser(userId: string, options: FindMemoriesOptions = {}, executor: DbExecutor = db): Promise<Memory[]> {
    if (!userId) return [];
    const limit = clampLimit(options.limit, 10);
    const minConfidence = options.minConfidence ?? 0.5;
    const typeFilter = options.type ? sql`AND type = ${options.type}::memory_type` : sql``;

    const result = await executor.execute<MemoryRow>(sql`
      SELECT ${MEMORY_COLUMNS} FROM memories
      WHERE user_id = ${userId}::uuid AND confidence >= ${minConfidence} ${typeFilter}
      ORDER BY importance DESC, created_at DESC
      LIMIT ${limit}
    `);
    return result.rows.map(toMemory);
  },

  /** Case-insensitive substring search on content, strictly scoped to userId. */
  async searchByKeyword(userId: string, keyword: string, limit = 5, executor: DbExecutor = db): Promise<Memory[]> {
    if (!userId || !keyword) return [];
    const pattern = `%${escapeLike(keyword)}%`;
    const result = await executor.execute<MemoryRow>(sql`
      SELECT ${MEMORY_COLUMNS} FROM memories
      WHERE user_id = ${userId}::uuid AND content ILIKE ${pattern} ESCAPE '\\'
      ORDER BY importance DESC, created_at DESC
      LIMIT ${limit}
    `);
    return result.rows.map(toMemory);
  },

  /**
   * Nearest memories by cosine distance, strictly scoped to userId. Rows without an embedding never match.
   * `score` = 1 - cosine distance (HNSW `vector_cosine_ops` index).
   */
  async searchByEmbedding(
    userId: string,
    embedding: readonly number[],
    limit = 5,
    executor: DbExecutor = db
  ): Promise<ScoredMemory[]> {
    if (!userId || embedding.length === 0) return [];
    const vector = sql`${toVectorLiteral(embedding)}::vector`;
    const result = await executor.execute<MemoryRow & { score: number | string }>(sql`
      SELECT ${MEMORY_COLUMNS}, (1 - (embedding <=> ${vector}))::float8 AS score
      FROM memories
      WHERE user_id = ${userId}::uuid AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vector} ASC
      LIMIT ${clampLimit(limit, 5)}
    `);
    return result.rows.map(toScoredMemory);
  },

  /** Deletes the memory with exactly this type and content, strictly scoped to userId. Returns how many were removed. */
  async deleteByContent(
    userId: string,
    type: MemoryType,
    content: string,
    executor: DbExecutor = db
  ): Promise<number> {
    if (!userId || !content) return 0;
    const result = await executor.execute(sql`
      DELETE FROM memories WHERE user_id = ${userId}::uuid AND type = ${type}::memory_type AND content = ${content}
    `);
    return result.rowCount ?? 0;
  },

  /** Delete a memory strictly scoped to userId. */
  async delete(memoryId: string, userId: string, executor: DbExecutor = db): Promise<boolean> {
    if (!memoryId || !userId) return false;
    const result = await executor.execute(sql`
      DELETE FROM memories WHERE id = ${memoryId}::uuid AND user_id = ${userId}::uuid
    `);
    return (result.rowCount ?? 0) > 0;
  },
};

export type MemoryRepository = typeof memoryRepository;
