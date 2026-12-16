import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ts, createdAt, updatedAt } from './_columns.js';
import {
  messageRoleEnum,
  bookingSessionStatusEnum,
  agentEventTypeEnum,
  agentEventStatusEnum,
} from './enums.schema.js';
import { usersTable } from './users.schema.js';
import { moviesTable, showsTable } from './catalog.schema.js';

export const conversationsTable = pgTable(
  'conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => usersTable.id, { onDelete: 'set null' }), // null = guest
    draft: jsonb('draft'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    userActiveIdx: index('conversations_user_active_idx').on(
      t.userId,
      t.isActive,
      t.updatedAt.desc()
    ),
  })
);

export const messagesTable = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversationsTable.id, { onDelete: 'cascade' }),
    role: messageRoleEnum('role').notNull(),
    content: text('content'),
    widgets: jsonb('widgets').notNull().default(sql`'[]'::jsonb`), // movies / shows payloads
    bookingSummary: jsonb('booking_summary'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    convCreatedIdx: index('messages_conv_created_idx').on(t.conversationId, t.createdAt.desc()),
    contentLen: check('messages_content_len', sql`char_length(${t.content}) <= 4000`),
  })
);

export const conversationSummariesTable = pgTable(
  'conversation_summaries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .unique()
      .references(() => conversationsTable.id, { onDelete: 'cascade' }),
    summary: text('summary').notNull(),
    summarizedUntilMessageId: uuid('summarized_until_message_id').references(
      () => messagesTable.id,
      { onDelete: 'set null' }
    ),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    summaryLen: check('conversation_summaries_summary_len', sql`char_length(${t.summary}) <= 2000`),
  })
);

export const bookingSessionsTable = pgTable(
  'booking_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => usersTable.id, { onDelete: 'set null' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversationsTable.id, { onDelete: 'cascade' }),
    movieId: text('movie_id').references(() => moviesTable.id, { onDelete: 'set null' }),
    showId: uuid('show_id').references(() => showsTable.id, { onDelete: 'set null' }),
    theatreId: text('theatre_id').notNull().default('QuickShow Cinema Main'),
    seatCount: integer('seat_count').notNull().default(0),
    selectedSeats: text('selected_seats').array().notNull().default(sql`'{}'::text[]`),
    status: bookingSessionStatusEnum('status').notNull().default('browsing'),
    version: integer('version').notNull().default(1), // optimistic lock
    // Working memory beyond the selection itself (see booking-session.types.ts `BookingSlots`).
    slots: jsonb('slots').notNull().default(sql`'{}'::jsonb`),
    temporaryPreferences: jsonb('temporary_preferences').notNull().default(sql`'[]'::jsonb`),
    pendingConfirmation: jsonb('pending_confirmation'),
    expiresAt: ts('expires_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    conversationIdx: index('booking_sessions_conversation_idx').on(t.conversationId),
    userStatusIdx: index('booking_sessions_user_status_idx').on(t.userId, t.status),
    expiryIdx: index('booking_sessions_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.expiresAt} is not null`), // TTL sweeper
  })
);

export const agentEventsTable = pgTable(
  'agent_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversationsTable.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => messagesTable.id, { onDelete: 'set null' }),
    type: agentEventTypeEnum('type').notNull(),
    toolName: text('tool_name'),
    status: agentEventStatusEnum('status').notNull().default('pending'),
    message: text('message'),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    durationMs: integer('duration_ms'),
    createdAt: createdAt(),
  },
  (t) => ({
    convCreatedIdx: index('agent_events_conv_created_idx').on(t.conversationId, t.createdAt),
  })
);
