import {
  pgTable,
  uuid,
  text,
  real,
  jsonb,
  vector,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt, updatedAt } from './_columns.js';
import { memoryTypeEnum, dataSourceEnum } from './enums.schema.js';
import { usersTable } from './users.schema.js';
import { conversationsTable, messagesTable } from './chat.schema.js';

// Placeholder: match the dimension of the embedding model once chosen (open question Q3).
export const EMBEDDING_DIMENSIONS = 1536;

export const memoriesTable = pgTable(
  'memories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversationsTable.id, {
      onDelete: 'set null',
    }),
    type: memoryTypeEnum('type').notNull().default('preference'),
    content: text('content').notNull(),
    source: dataSourceEnum('source').notNull().default('explicit'),
    sourceMessageId: uuid('source_message_id').references(() => messagesTable.id, {
      onDelete: 'set null',
    }),
    confidence: real('confidence').notNull().default(1),
    importance: real('importance').notNull().default(0.5),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    userTypeIdx: index('memories_user_type_idx').on(t.userId, t.type),
    userCreatedIdx: index('memories_user_created_idx').on(t.userId, t.createdAt.desc()),
    embeddingIdx: index('memories_embedding_hnsw_idx').using(
      'hnsw',
      t.embedding.op('vector_cosine_ops')
    ),
    scoreRange: check(
      'memories_score_range',
      sql`${t.confidence} between 0 and 1 and ${t.importance} between 0 and 1`
    ),
  })
);

export const userPreferencesTable = pgTable(
  'user_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    source: dataSourceEnum('source').notNull().default('explicit'),
    confidence: real('confidence').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    userKeyUq: uniqueIndex('user_preferences_user_key_uq').on(t.userId, t.key),
    confidenceRange: check(
      'user_preferences_confidence_range',
      sql`${t.confidence} between 0 and 1`
    ),
  })
);
