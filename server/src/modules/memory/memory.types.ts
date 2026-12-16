import { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '../../db/schema/memory.schema.js';
import {
  PREFERENCE_POLARITIES,
  PREFERENCE_STATUSES,
  type PreferencePolarity,
  type PreferenceStatus,
} from './preference-learning.types.js';

export { EMBEDDING_DIMENSIONS };

/** Mirrors the `memory_type` Postgres enum. */
export const MEMORY_TYPE = {
  PREFERENCE: 'preference',
  FACT: 'fact',
  INTEREST: 'interest',
  EPISODE: 'episode',
  CONVERSATION_INSIGHT: 'conversation_insight',
} as const;

export const MEMORY_TYPES = Object.values(MEMORY_TYPE);
export type MemoryType = (typeof MEMORY_TYPES)[number];

/** Mirrors the `data_source` Postgres enum. */
export const DATA_SOURCES = ['explicit', 'inferred', 'system'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/** Intent labels the context builder passes to the retriever. Same values as the old `INTENT_TYPES`. */
export const INTENT_TYPES = {
  BOOKING_ACTION: 'booking_action',
  RECOMMENDATION: 'recommendation',
  HISTORY: 'history',
  CONVERSATION_REFERENCE: 'conversation_reference',
  GENERAL: 'general',
} as const;
export type IntentType = (typeof INTENT_TYPES)[keyof typeof INTENT_TYPES];

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const scoreSchema = z.number().min(0).max(1);
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)])
);
const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), jsonValueSchema);

/** A memory as returned to callers. The embedding vector is never selected (it is large and only used for search). */
export interface Memory {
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
  createdAt: Date;
  updatedAt: Date;
}

/** A memory returned by vector search: `score` is the cosine similarity (`1 - cosine distance`, 1 = identical). */
export type ScoredMemory = Memory & { score?: number };

export const createMemorySchema = z.object({
  userId: z.string().min(1, 'userId is strictly required for memory creation'),
  conversationId: z.string().min(1).nullish(),
  type: z.enum(MEMORY_TYPES).default(MEMORY_TYPE.PREFERENCE),
  content: z.string().min(1),
  source: z.enum(DATA_SOURCES).default('explicit'),
  sourceMessageId: z.string().min(1).nullish(),
  confidence: scoreSchema.default(1),
  importance: scoreSchema.default(0.5),
  /** Optional: no code in the app produces embeddings yet. Must be exactly EMBEDDING_DIMENSIONS long when present. */
  embedding: z
    .array(z.number().finite())
    .length(EMBEDDING_DIMENSIONS, `embedding must have ${EMBEDDING_DIMENSIONS} dimensions`)
    .nullish(),
  metadata: jsonObjectSchema.default({}),
});
export type CreateMemoryInput = z.input<typeof createMemorySchema>;
export type ParsedCreateMemoryInput = z.output<typeof createMemorySchema>;

export const updateMemorySchema = z
  .object({
    content: z.string().min(1),
    type: z.enum(MEMORY_TYPES),
    confidence: scoreSchema,
    importance: scoreSchema,
    embedding: z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS).nullable(),
    metadata: jsonObjectSchema,
  })
  .partial();
export type UpdateMemoryInput = z.input<typeof updateMemorySchema>;

export interface FindMemoriesOptions {
  type?: MemoryType;
  /** Clamped to 1..50. Default 10. */
  limit?: number;
  /** Default 0.5. */
  minConfidence?: number;
}

export interface UserPreference {
  _id: string;
  userId: string;
  key: string;
  value: JsonValue;
  /** `negative` means the user avoids this value (a dislike), not that the preference is unset. */
  polarity: PreferencePolarity;
  source: DataSource;
  confidence: number;
  /** Only `active` preferences are applied. */
  status: PreferenceStatus;
  positiveEvidence: number;
  negativeEvidence: number;
  independentCount: number;
  lastObservedAt: Date | null;
  lastConfirmedAt: Date | null;
  lastCalculatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const upsertPreferenceSchema = z.object({
  userId: z.string().min(1),
  key: z.string().min(1),
  value: jsonValueSchema,
  polarity: z.enum(PREFERENCE_POLARITIES).default('positive'),
  source: z.enum(DATA_SOURCES).default('explicit'),
  confidence: scoreSchema.default(1),
  status: z.enum(PREFERENCE_STATUSES).default('active'),
});
export type UpsertPreferenceInput = z.input<typeof upsertPreferenceSchema>;

/** What the extractor reports back for each preference it persisted. */
export interface ExtractedPreference {
  key: string;
  value: string;
  polarity: PreferencePolarity;
  source: DataSource;
  confidence: number;
}

/** Structural contracts so the extractor / retriever / summary service can be built with fakes or other implementations. */
export interface MemoryRepositoryPort {
  create(data: CreateMemoryInput): Promise<Memory>;
  findByUser(userId: string, options?: FindMemoriesOptions): Promise<Memory[]>;
  searchByKeyword(userId: string, keyword: string, limit?: number): Promise<Memory[]>;
}
export interface MemoryWriterPort {
  upsertByContent(data: CreateMemoryInput): Promise<Memory>;
  /** Optional: removes a memory that a new statement contradicts. Returns how many rows were removed. */
  deleteByContent?(userId: string, type: MemoryType, content: string): Promise<number>;
}
export interface UserPreferenceRepositoryPort {
  upsertPreference(input: UpsertPreferenceInput): Promise<UserPreference | null>;
  /** Optional: lets a changed single-valued preference retire the memory of the old value. */
  getUserPreferences?(userId: string): Promise<UserPreference[]>;
  /** Optional: lets a user's "forget about X" delete the saved row. */
  deletePreferenceValue?(userId: string, key: string, value: string): Promise<UserPreference[]>;
}
export interface MemoryVectorStorePort {
  search(params: { userId: string; embedding?: readonly number[] | null; limit?: number }): Promise<ScoredMemory[]>;
}

/** Row shape of `conversation_summaries` as the summary service needs it. */
export interface ConversationSummaryRecord {
  conversationId: string;
  summary: string;
  summarizedUntilMessageId: string | null;
  version: number;
}

/** Implemented by `src/modules/chat/conversation-summary.repository.ts` (ported separately). */
export interface ConversationSummaryRepositoryPort {
  getSummary(conversationId: string): Promise<ConversationSummaryRecord | null>;
  upsertSummary(
    conversationId: string,
    summary: string,
    summarizedUntilMessageId: string | null
  ): Promise<ConversationSummaryRecord>;
}

export interface SummarizableMessage {
  _id: string;
  content?: string | null;
  bookingSummary?: {
    movieTitle?: string;
    showTime?: string;
    seats?: readonly string[];
  } | null;
}

/** Implemented by the chat message repository. Returns messages created after `afterMessageId` (all when null), oldest first. */
export interface MessageRepositoryPort {
  getMessagesAfter(
    conversationId: string,
    afterMessageId: string | null,
    limit: number
  ): Promise<SummarizableMessage[]>;
}
