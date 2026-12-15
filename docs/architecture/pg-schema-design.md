# PostgreSQL Schema Design (MongoDB → PostgreSQL, Drizzle ORM)

Status: **PROPOSAL, awaiting approval.** Greenfield schema: no data migration from Mongo (no real users). No backend code, dependency, or migration has been changed.
Scope: schema design only. Repository/service cutover is a later phase (see `tasks/plan.md`).

## 1. Source inventory (Mongo → Postgres)

| Mongo collection | Postgres table | Notes |
|---|---|---|
| User | `users` + `user_favorites` | `favorites: [String]` becomes a join table |
| Movie | `movies` + `genres` + `movie_genres` | TMDB string `_id` kept as the PK |
| Show | `shows` + `show_seats` | `occupiedSeates` map becomes rows with a unique constraint |
| Booking | `bookings` | `bookedSeates` becomes `seat_ids text[]` |
| Reservation | `reservations` | |
| ChatConversation (+ embedded `messages`) | `conversations` | |
| Message | `messages` | one table; the embedded `ChatConversation.messages[]` is dropped |
| ConversationSummary | `conversation_summaries` | |
| BookingSession | `booking_sessions` | |
| AgentEvent | `agent_events` | |
| Memory | `memories` | `embedding` becomes pgvector, replaces Atlas `$vectorSearch` |
| UserPreference | `user_preferences` | |
| AiUsage | `ai_usage` | |
| (in-memory Map) idempotency | `idempotency_keys` (optional, phase 2) | currently lost on restart |

Not migrated: Redis seat holds (ADR-003 stays as is). Postgres stays the durable source of truth (ADR-002).

## 2. Design decisions

1. **UUID PKs** (`defaultRandom()`), except `movies.id` (TMDB id, `text`) and `ai_usage.month`.
2. **Real FKs** replace Mongo string refs (`user`, `show`, `conversationId`, ...). Cascade rules are listed per table.
3. **Typed columns** replace `String` dates and `Mixed`: `showDateTime` (ISO string) becomes `timestamptz`, `release_date` becomes `date`, money becomes `numeric(10,2)` (never float).
4. **Concurrency:** seat double-booking is prevented by `PRIMARY KEY (show_id, seat_id)` on `show_seats`. The current `show.occupiedSeates[seat] = user; save()` is a read-modify-write race. In Postgres, confirm is `INSERT ... ON CONFLICT DO NOTHING RETURNING` inside one transaction; if fewer rows come back than seats requested, roll back.
5. **No TTL indexes in Postgres.** `booking_sessions.expires_at` and `reservations.expires_at` need a sweeper (Inngest cron already exists in `server/inngest`). Partial indexes keep the sweep cheap.
6. **Enums** as `pgEnum` for closed sets (status, role, type). Adding a value later is `ALTER TYPE ... ADD VALUE`.
7. **Typos fixed at the boundary:** `bookedSeates`, `occupiedSeates`, `original_laguage` become `seat_ids`, `show_seats`, `original_language`. Mapping lives in the repository layer so the API contract (`movies`, `shows`, `bookingSummary` widget keys) stays stable, per `.claude/rules/mcp-tool-architecture.md`.
8. snake_case DB names, camelCase TS keys, `timestamptz` everywhere, `created_at`/`updated_at` on mutable tables.

## 3. Drizzle schema (proposed)

Target location: `server/drizzle/schemas/*.schema.ts`, re-exported from `schemas/index.ts`; migrations in `server/drizzle/migrations/`.

```ts
import {
  pgTable, pgEnum, uuid, text, integer, numeric, boolean, timestamp, date,
  jsonb, real, primaryKey, index, uniqueIndex, check, vector,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts('created_at').defaultNow().notNull();
const updatedAt = () => ts('updated_at').defaultNow().notNull();

// ---------- enums ----------
export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);
export const bookingStatusEnum = pgEnum('booking_status', [
  'PENDING', 'PAYMENT_PENDING', 'CONFIRMED', 'FAILED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED',
]);
export const reservationStatusEnum = pgEnum('reservation_status', [
  'PENDING', 'HELD', 'CONFIRMED', 'EXPIRED', 'CANCELLED',
]);
export const messageRoleEnum = pgEnum('message_role', ['user', 'assistant']);
export const bookingSessionStatusEnum = pgEnum('booking_session_status', [
  'browsing', 'movie_selected', 'show_selected', 'availability_checked',
  'seats_selected', 'review', 'confirmed', 'cancelled', 'expired',
]);
export const agentEventTypeEnum = pgEnum('agent_event_type', [
  'tool:start', 'tool:success', 'tool:error', 'agent:status',
]);
export const agentEventStatusEnum = pgEnum('agent_event_status', [
  'pending', 'running', 'success', 'error',
]);
export const memoryTypeEnum = pgEnum('memory_type', [
  'preference', 'fact', 'interest', 'episode', 'conversation_insight',
]);
export const dataSourceEnum = pgEnum('data_source', ['explicit', 'inferred', 'system']);

// ---------- users ----------
export const usersTable = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),                 // stored lowercase
  passwordHash: text('password_hash').notNull(),  // was `password`
  image: text('image').notNull().default(''),
  role: userRoleEnum('role').notNull().default('user'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  emailUq: uniqueIndex('users_email_uq').on(sql`lower(${t.email})`),
}));

// ---------- catalog ----------
export const moviesTable = pgTable('movies', {
  id: text('id').primaryKey(),                    // TMDB id, same as Mongo _id
  title: text('title').notNull(),
  overview: text('overview').notNull(),
  posterPath: text('poster_path').notNull(),
  backdropPaths: text('backdrop_paths').array().notNull().default(sql`'{}'`),
  releaseDate: date('release_date').notNull(),
  originalLanguage: text('original_language'),    // was original_laguage
  tagline: text('tagline'),
  voteAverage: numeric('vote_average', { precision: 3, scale: 1 }).notNull(),
  runtime: integer('runtime').notNull(),
  casts: jsonb('casts').notNull().default(sql`'[]'`),   // display-only TMDB cast objects
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  titleIdx: index('movies_title_idx').on(t.title),
}));

export const genresTable = pgTable('genres', {
  id: integer('id').primaryKey(),                 // TMDB genre id
  name: text('name').notNull().unique(),
});

export const movieGenresTable = pgTable('movie_genres', {
  movieId: text('movie_id').notNull().references(() => moviesTable.id, { onDelete: 'cascade' }),
  genreId: integer('genre_id').notNull().references(() => genresTable.id, { onDelete: 'restrict' }),
}, (t) => ({
  pk: primaryKey({ columns: [t.movieId, t.genreId] }),
  genreIdx: index('movie_genres_genre_idx').on(t.genreId),
}));

export const userFavoritesTable = pgTable('user_favorites', {
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  movieId: text('movie_id').notNull().references(() => moviesTable.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.movieId] }),
}));

// ---------- shows & seats ----------
export const showsTable = pgTable('shows', {
  id: uuid('id').defaultRandom().primaryKey(),
  movieId: text('movie_id').notNull().references(() => moviesTable.id, { onDelete: 'restrict' }),
  startsAt: ts('starts_at').notNull(),            // was showDateTime ISO string
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  startsIdx: index('shows_starts_at_idx').on(t.startsAt),
  movieStartsIdx: index('shows_movie_starts_idx').on(t.movieId, t.startsAt),
}));

// Confirmed (paid) seats only. Redis keeps temporary holds (ADR-003).
export const showSeatsTable = pgTable('show_seats', {
  showId: uuid('show_id').notNull().references(() => showsTable.id, { onDelete: 'cascade' }),
  seatId: text('seat_id').notNull(),              // e.g. 'A1'
  bookingId: uuid('booking_id').notNull().references(() => bookingsTable.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
}, (t) => ({
  pk: primaryKey({ columns: [t.showId, t.seatId] }),   // double-booking guard
  bookingIdx: index('show_seats_booking_idx').on(t.bookingId),
}));

// ---------- booking ----------
export const bookingsTable = pgTable('bookings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'restrict' }),
  showId: uuid('show_id').notNull().references(() => showsTable.id, { onDelete: 'restrict' }),
  seatIds: text('seat_ids').array().notNull(),    // was bookedSeates
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  status: bookingStatusEnum('status').notNull().default('PENDING'),  // replaces isPaid (see Q1)
  paymentLink: text('payment_link'),
  expiresAt: ts('expires_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  userIdx: index('bookings_user_created_idx').on(t.userId, t.createdAt),
  showIdx: index('bookings_show_idx').on(t.showId),
  expiryIdx: index('bookings_pending_expiry_idx').on(t.expiresAt)
    .where(sql`${t.status} in ('PENDING','PAYMENT_PENDING')`),
}));

export const reservationsTable = pgTable('reservations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'restrict' }),
  showId: uuid('show_id').notNull().references(() => showsTable.id, { onDelete: 'restrict' }),
  seatIds: text('seat_ids').array().notNull(),
  status: reservationStatusEnum('status').notNull().default('HELD'),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  expiresAt: ts('expires_at').notNull(),
  idempotencyKey: text('idempotency_key'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  showStatusIdx: index('reservations_show_status_idx').on(t.showId, t.status),
  heldExpiryIdx: index('reservations_held_expiry_idx').on(t.expiresAt)
    .where(sql`${t.status} = 'HELD'`),             // sweeper
  idemUq: uniqueIndex('reservations_idem_uq').on(t.userId, t.idempotencyKey)
    .where(sql`${t.idempotencyKey} is not null`),
}));

// ---------- chat ----------
export const conversationsTable = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => usersTable.id, { onDelete: 'set null' }), // null = guest
  draft: jsonb('draft'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  userActiveIdx: index('conversations_user_active_idx').on(t.userId, t.isActive, t.updatedAt.desc()),
}));

export const messagesTable = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversationsTable.id, { onDelete: 'cascade' }),
  role: messageRoleEnum('role').notNull(),
  content: text('content'),
  widgets: jsonb('widgets').notNull().default(sql`'[]'`),   // movies / shows payloads
  bookingSummary: jsonb('booking_summary'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  convCreatedIdx: index('messages_conv_created_idx').on(t.conversationId, t.createdAt.desc()),
  contentLen: check('messages_content_len', sql`char_length(${t.content}) <= 4000`),
}));

export const conversationSummariesTable = pgTable('conversation_summaries', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().unique()
    .references(() => conversationsTable.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  summarizedUntilMessageId: uuid('summarized_until_message_id')
    .references(() => messagesTable.id, { onDelete: 'set null' }),
  version: integer('version').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  summaryLen: check('conv_summary_len', sql`char_length(${t.summary}) <= 2000`),
}));

export const bookingSessionsTable = pgTable('booking_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => usersTable.id, { onDelete: 'set null' }),
  conversationId: uuid('conversation_id').notNull()
    .references(() => conversationsTable.id, { onDelete: 'cascade' }),
  movieId: text('movie_id').references(() => moviesTable.id, { onDelete: 'set null' }),
  showId: uuid('show_id').references(() => showsTable.id, { onDelete: 'set null' }),
  theatreId: text('theatre_id').notNull().default('QuickShow Cinema Main'),
  seatCount: integer('seat_count').notNull().default(0),
  selectedSeats: text('selected_seats').array().notNull().default(sql`'{}'`),
  status: bookingSessionStatusEnum('status').notNull().default('browsing'),
  version: integer('version').notNull().default(1),          // optimistic lock
  expiresAt: ts('expires_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  convIdx: index('booking_sessions_conv_idx').on(t.conversationId),
  userStatusIdx: index('booking_sessions_user_status_idx').on(t.userId, t.status),
  expiryIdx: index('booking_sessions_expiry_idx').on(t.expiresAt)
    .where(sql`${t.expiresAt} is not null`),                  // TTL sweeper
}));
// movie_title column dropped: derive via join on movies.

export const agentEventsTable = pgTable('agent_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull()
    .references(() => conversationsTable.id, { onDelete: 'cascade' }),
  messageId: uuid('message_id').references(() => messagesTable.id, { onDelete: 'set null' }),
  type: agentEventTypeEnum('type').notNull(),
  toolName: text('tool_name'),
  status: agentEventStatusEnum('status').notNull().default('pending'),
  message: text('message'),
  metadata: jsonb('metadata').notNull().default(sql`'{}'`),
  startedAt: ts('started_at'),
  completedAt: ts('completed_at'),
  durationMs: integer('duration_ms'),
  createdAt: createdAt(),
}, (t) => ({
  convCreatedIdx: index('agent_events_conv_created_idx').on(t.conversationId, t.createdAt),
}));

// ---------- memory ----------
export const memoriesTable = pgTable('memories', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').references(() => conversationsTable.id, { onDelete: 'set null' }),
  type: memoryTypeEnum('type').notNull().default('preference'),
  content: text('content').notNull(),
  source: dataSourceEnum('source').notNull().default('explicit'),
  sourceMessageId: uuid('source_message_id').references(() => messagesTable.id, { onDelete: 'set null' }),
  confidence: real('confidence').notNull().default(1),
  importance: real('importance').notNull().default(0.5),
  embedding: vector('embedding', { dimensions: 1536 }),       // dimension: see Q3
  metadata: jsonb('metadata').notNull().default(sql`'{}'`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  userTypeIdx: index('memories_user_type_idx').on(t.userId, t.type),
  userCreatedIdx: index('memories_user_created_idx').on(t.userId, t.createdAt.desc()),
  embeddingIdx: index('memories_embedding_hnsw').using('hnsw', t.embedding.op('vector_cosine_ops')),
  confRange: check('memories_conf_range', sql`${t.confidence} between 0 and 1 and ${t.importance} between 0 and 1`),
}));

export const userPreferencesTable = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  value: jsonb('value').notNull(),
  source: dataSourceEnum('source').notNull().default('explicit'),
  confidence: real('confidence').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  userKeyUq: uniqueIndex('user_preferences_user_key_uq').on(t.userId, t.key),
}));

// ---------- budget ----------
export const aiUsageTable = pgTable('ai_usage', {
  month: text('month').primaryKey(),              // 'YYYY-MM'
  spentUsd: numeric('spent_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  updatedAt: updatedAt(),
}, (t) => ({
  monthFmt: check('ai_usage_month_fmt', sql`${t.month} ~ '^\d{4}-\d{2}$'`),
}));
```

Optional phase 2 (replaces the in-memory `Map` in `idempotency.service.js`):

```ts
export const idempotencyKeysTable = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  requestHash: text('request_hash').notNull(),
  status: text('status').notNull(),               // PROCESSING | COMPLETED | FAILED
  responseStatus: integer('response_status'),
  responseBody: jsonb('response_body'),
  expiresAt: ts('expires_at').notNull(),
  createdAt: createdAt(),
}, (t) => ({ expiresIdx: index('idempotency_expires_idx').on(t.expiresAt) }));
```

## 4. Query-shape review (database-optimizer lens)

Every hot Mongo query has a matching index. Verify each with `EXPLAIN (ANALYZE, BUFFERS)` on seeded data before cutover; create indexes `CONCURRENTLY` on any non-empty table.

| Hot path (source) | Query | Index |
|---|---|---|
| `searchShows.tool.js`, `show.controller.js` | upcoming shows by `starts_at >= now()` joined to movie, ordered by `starts_at` | `shows_starts_at_idx` |
| show dates for a movie (`show.controller.js:117`) | `WHERE movie_id = $1 AND starts_at >= now()` | `shows_movie_starts_idx` |
| `suggestSeats`, `showAvailability`, `inventory.service` | occupied seats for one show | PK `(show_id, seat_id)` (prefix scan) |
| `context.builder.js` | user's recent bookings | `bookings_user_created_idx` |
| `reservation.service.js:144` | expired HELD reservations | `reservations_held_expiry_idx` (partial) |
| `message.repository` | last N messages of a conversation | `messages_conv_created_idx` |
| `memory.vectorStore.js` | top-k by cosine for one user | `memories_embedding_hnsw` + `user_id` filter |
| `userPreference.repository` | upsert by `(user_id, key)` | `user_preferences_user_key_uq` |

Notes:
- **Vector search with a `user_id` filter:** HNSW applies the filter after the index scan, so a user with few memories can get fewer than k rows. If recall matters, set `hnsw.iterative_scan = relaxed_order` (pgvector ≥ 0.8) or fall back to a seq scan per user, since each user has few memories. Decide after measuring.
- **Write amplification:** `agent_events` is append-heavy. One composite index only. Add a retention job (e.g. delete > 30 days) or monthly partitioning if volume grows.
- **Counters:** `ai_usage` increments must be atomic: `INSERT ... ON CONFLICT (month) DO UPDATE SET spent_usd = ai_usage.spent_usd + EXCLUDED.spent_usd`.

## 5. Raw-SQL conventions for the repository phase (raw-sql-query lens)

Repositories use `db.execute<Row>(sql\`...\`)`, parameterized, typed rows, `::int` casts on aggregates, no `SELECT *`, `RETURNING` instead of re-select, `db.transaction` for multi-statement writes. Seat confirm example:

```ts
const res = await tx.execute<{ seat_id: string }>(sql`
  INSERT INTO public.show_seats (show_id, seat_id, booking_id, user_id)
  SELECT ${showId}, s, ${bookingId}, ${userId} FROM unnest(${seatIds}::text[]) AS s
  ON CONFLICT (show_id, seat_id) DO NOTHING
  RETURNING seat_id
`);
if (res.rows.length !== seatIds.length) throw new ConflictError('Seat already taken'); // tx rolls back
```

## 6. Data migration

None. The Mongo database holds no real users, so there is no data to move. The Postgres schema is built from scratch, modelled on the existing Mongoose schemas. Dev/demo data (movies, shows) comes from a seed script, not an ETL.

## 7. Open questions (need your decision)

- **Q1. Booking status.** Mongo has only `isPaid`; the code has a 7-state machine (`bookingStateMachine.js`). Proposal: `status` enum, drop `is_paid`. Alternative: keep `is_paid` only.
- **Q2. User identity.** `@clerk/express` is referenced in `server/inngest/index.js`, while `user.model.js` stores `password`. Which is the real auth source? If Clerk, `users` needs `clerk_id text unique` and `password_hash` may be nullable.
- **Q3. Embedding dimension.** No embedding code found in the repo, only the search call. Which model produces vectors? `vector(1536)` is a placeholder.
- **Q4. Duplicate chat storage.** Both `ChatConversation.messages[]` (embedded) and `Message` (separate) exist. Proposal: single `messages` table (above). Confirm the embedded array is legacy.
- **Q5. Hosting.** Neon, Supabase, or self-hosted? Needs `pgvector` support (all three have it).
- **Q6. Seat model.** Proposal keeps only confirmed seats in `show_seats`. Alternative: pre-create one row per physical seat per show (a seat map table) to support per-seat pricing. Not needed today.
