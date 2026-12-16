import {
  pgTable,
  uuid,
  text,
  real,
  integer,
  boolean,
  jsonb,
  vector,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ts, createdAt, updatedAt } from './_columns.js';
import {
  memoryTypeEnum,
  dataSourceEnum,
  preferencePolarityEnum,
  preferenceStatusEnum,
  preferenceScopeEnum,
  evidenceSourceEnum,
  preferenceEventTypeEnum,
  recommendationKindEnum,
  selectionOriginEnum,
  recommendationOutcomeEnum,
} from './enums.schema.js';
import { usersTable } from './users.schema.js';
import { bookingsTable } from './booking.schema.js';
import { bookingSessionsTable, conversationsTable, messagesTable } from './chat.schema.js';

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

/**
 * Semantic memory: one row per (user, key, value, polarity). A user can hold several genres, and a dislike is a
 * negative row, not an overwrite. `status` decides whether the preference is applied (only `active` rows are).
 * The evidence columns are filled by the preference learning coordinator (Phase 3); explicit statements are active at once.
 */
export const userPreferencesTable = pgTable(
  'user_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    polarity: preferencePolarityEnum('polarity').notNull().default('positive'),
    source: dataSourceEnum('source').notNull().default('explicit'),
    confidence: real('confidence').notNull().default(1),
    status: preferenceStatusEnum('status').notNull().default('active'),
    positiveEvidence: real('positive_evidence').notNull().default(0),
    negativeEvidence: real('negative_evidence').notNull().default(0),
    independentCount: integer('independent_count').notNull().default(0),
    lastObservedAt: ts('last_observed_at'),
    lastConfirmedAt: ts('last_confirmed_at'),
    lastCalculatedAt: ts('last_calculated_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    userKeyValuePolarityUq: uniqueIndex('user_preferences_user_key_value_polarity_uq').on(
      t.userId,
      t.key,
      t.value,
      t.polarity
    ),
    userStatusIdx: index('user_preferences_user_status_idx').on(t.userId, t.status),
    confidenceRange: check(
      'user_preferences_confidence_range',
      sql`${t.confidence} between 0 and 1`
    ),
    evidenceNonNegative: check(
      'user_preferences_evidence_non_negative',
      sql`${t.positiveEvidence} >= 0 and ${t.negativeEvidence} >= 0 and ${t.independentCount} >= 0`
    ),
  })
);

/**
 * Exposure log: what the agent recommended, what else was available, what the user did with it.
 * Needed to tell an independent choice from one the agent nudged, so it must be written when the recommendation is shown.
 */
export const recommendationEventsTable = pgTable(
  'recommendation_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => bookingSessionsTable.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookingsTable.id, { onDelete: 'set null' }),
    kind: recommendationKindEnum('kind').notNull(),
    availableAlternatives: jsonb('available_alternatives').notNull().default(sql`'[]'::jsonb`),
    displayedAlternatives: jsonb('displayed_alternatives').notNull().default(sql`'[]'::jsonb`),
    recommendedOptions: jsonb('recommended_options').notNull().default(sql`'[]'::jsonb`),
    selectedOption: jsonb('selected_option'),
    selectionOrigin: selectionOriginEnum('selection_origin'),
    outcome: recommendationOutcomeEnum('outcome').notNull().default('pending'),
    policyVersion: text('policy_version').notNull().default('v1'),
    context: jsonb('context').notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => ({
    userCreatedIdx: index('recommendation_events_user_created_idx').on(t.userId, t.createdAt.desc()),
    sessionIdx: index('recommendation_events_session_idx').on(t.sessionId),
  })
);

/** Episodic memory: append-only preference evidence. Never updated; recalculation reads from here. */
export const preferenceEventsTable = pgTable(
  'preference_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => bookingSessionsTable.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookingsTable.id, { onDelete: 'set null' }),
    recommendationId: uuid('recommendation_id').references(() => recommendationEventsTable.id, {
      onDelete: 'set null',
    }),
    eventType: preferenceEventTypeEnum('event_type').notNull(),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    evidenceSource: evidenceSourceEnum('evidence_source').notNull(),
    scope: preferenceScopeEnum('scope').notNull(),
    polarity: preferencePolarityEnum('polarity').notNull().default('positive'),
    baseWeight: real('base_weight').notNull().default(0),
    context: jsonb('context').notNull().default(sql`'{}'::jsonb`),
    idempotencyKey: text('idempotency_key').notNull(),
    occurredAt: ts('occurred_at').defaultNow().notNull(),
    createdAt: createdAt(),
  },
  (t) => ({
    userIdempotencyUq: uniqueIndex('preference_events_user_idempotency_uq').on(t.userId, t.idempotencyKey),
    userKeyOccurredIdx: index('preference_events_user_key_occurred_idx').on(t.userId, t.key, t.occurredAt.desc()),
    sessionIdx: index('preference_events_session_idx').on(t.sessionId),
    bookingIdx: index('preference_events_booking_idx').on(t.bookingId),
    weightRange: check('preference_events_weight_range', sql`${t.baseWeight} between 0 and 1`),
  })
);

/** Versioned learning parameters. At most one row is active; the code falls back to built-in defaults when none is. */
export const preferenceLearningConfigTable = pgTable(
  'preference_learning_config',
  {
    version: integer('version').primaryKey().generatedAlwaysAsIdentity(),
    evidenceWeights: jsonb('evidence_weights').notNull(),
    confidenceThresholds: jsonb('confidence_thresholds').notNull(),
    minIndependentObservations: integer('min_independent_observations').notNull(),
    minEffectiveWeight: real('min_effective_weight').notNull(),
    halfLifeDays: real('half_life_days').notNull(),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    singleActiveUq: uniqueIndex('preference_learning_config_single_active_uq')
      .on(t.isActive)
      .where(sql`${t.isActive}`),
    halfLifePositive: check('preference_learning_config_half_life_positive', sql`${t.halfLifeDays} > 0`),
    minimumsNonNegative: check(
      'preference_learning_config_minimums_non_negative',
      sql`${t.minIndependentObservations} >= 0 and ${t.minEffectiveWeight} >= 0`
    ),
  })
);

/**
 * Per-user privacy controls for learning from behaviour. No row means the defaults: learning on, nothing cleared.
 * `evidenceClearedAt` marks when the user last reset or deleted their history; bookings confirmed before it are never learned from again.
 */
export const userLearningSettingsTable = pgTable('user_learning_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => usersTable.id, { onDelete: 'cascade' }),
  implicitLearning: boolean('implicit_learning').notNull().default(true),
  evidenceClearedAt: ts('evidence_cleared_at'),
  updatedAt: updatedAt(),
});
