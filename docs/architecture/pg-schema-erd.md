# PostgreSQL Schema ERD (proposal)

Companion to [pg-schema-design.md](pg-schema-design.md). Status: awaiting approval.
Legend: PK primary key, FK foreign key, UK unique. `_arr` = Postgres array. Every table also has `created_at`/`updated_at` (timestamptz, default now()) unless noted in the comment.

## 1. Entity-relationship diagram

```mermaid
erDiagram
    users ||--o{ user_favorites : "favorites (CASCADE)"
    movies ||--o{ user_favorites : "favorited (CASCADE)"
    movies ||--o{ movie_genres : "has (CASCADE)"
    genres ||--o{ movie_genres : "tags (RESTRICT)"
    movies ||--o{ shows : "screened (RESTRICT)"
    shows ||--o{ show_seats : "occupies (CASCADE)"
    bookings ||--o{ show_seats : "owns (CASCADE)"
    users ||--o{ show_seats : "holds (RESTRICT)"
    users ||--o{ bookings : "places (RESTRICT)"
    shows ||--o{ bookings : "booked for (RESTRICT)"
    users ||--o{ reservations : "reserves (RESTRICT)"
    shows ||--o{ reservations : "reserved for (RESTRICT)"
    users |o--o{ conversations : "owns (SET NULL, guest = null)"
    conversations ||--o{ messages : "contains (CASCADE)"
    conversations ||--o| conversation_summaries : "summarized by (CASCADE)"
    messages |o--o{ conversation_summaries : "summarized_until (SET NULL)"
    conversations ||--o{ booking_sessions : "drives (CASCADE)"
    users |o--o{ booking_sessions : "owns (SET NULL)"
    movies |o--o{ booking_sessions : "selected (SET NULL)"
    shows |o--o{ booking_sessions : "selected (SET NULL)"
    conversations ||--o{ agent_events : "logs (CASCADE)"
    messages |o--o{ agent_events : "during (SET NULL)"
    users ||--o{ memories : "remembers (CASCADE)"
    conversations |o--o{ memories : "learned in (SET NULL)"
    messages |o--o{ memories : "source (SET NULL)"
    users ||--o{ user_preferences : "prefers (CASCADE)"

    users {
        uuid id PK "default gen_random_uuid()"
        text name "NOT NULL"
        text email "NOT NULL, UK on lower(email)"
        text password_hash "NOT NULL (see Q2)"
        text image "NOT NULL default ''"
        user_role role "NOT NULL default user; user|admin"
    }
    movies {
        text id PK "TMDB id"
        text title "NOT NULL, index"
        text overview "NOT NULL"
        text poster_path "NOT NULL"
        text_arr backdrop_paths "NOT NULL default empty"
        date release_date "NOT NULL"
        text original_language "nullable"
        text tagline "nullable"
        numeric vote_average "NOT NULL numeric(3,1)"
        int runtime "NOT NULL"
        jsonb casts "NOT NULL default []"
    }
    genres {
        int id PK "TMDB genre id"
        text name UK "NOT NULL"
    }
    movie_genres {
        text movie_id PK "FK movies.id"
        int genre_id PK "FK genres.id, index"
    }
    user_favorites {
        uuid user_id PK "FK users.id"
        text movie_id PK "FK movies.id"
        timestamptz created_at "NOT NULL"
    }
    shows {
        uuid id PK "default gen_random_uuid()"
        text movie_id FK "NOT NULL, index (movie_id, starts_at)"
        timestamptz starts_at "NOT NULL, index"
        numeric price "NOT NULL numeric(10,2)"
    }
    show_seats {
        uuid show_id PK "FK shows.id"
        text seat_id PK "e.g. A1; PK blocks double booking"
        uuid booking_id FK "NOT NULL, index"
        uuid user_id FK "NOT NULL"
        timestamptz created_at "NOT NULL"
    }
    bookings {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "NOT NULL, index (user_id, created_at)"
        uuid show_id FK "NOT NULL, index"
        text_arr seat_ids "NOT NULL"
        numeric amount "NOT NULL numeric(10,2)"
        booking_status status "NOT NULL default PENDING (see Q1)"
        text payment_link "nullable"
        timestamptz expires_at "partial index where status in PENDING, PAYMENT_PENDING"
    }
    reservations {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "NOT NULL"
        uuid show_id FK "NOT NULL, index (show_id, status)"
        text_arr seat_ids "NOT NULL"
        reservation_status status "NOT NULL default HELD"
        numeric amount "NOT NULL numeric(10,2)"
        timestamptz expires_at "NOT NULL, partial index where status = HELD"
        text idempotency_key "UK (user_id, idempotency_key) where not null"
    }
    conversations {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "nullable (guest), index (user_id, is_active, updated_at desc)"
        jsonb draft "nullable"
        boolean is_active "NOT NULL default true"
    }
    messages {
        uuid id PK "default gen_random_uuid()"
        uuid conversation_id FK "NOT NULL, index (conversation_id, created_at desc)"
        message_role role "NOT NULL; user|assistant"
        text content "CHECK char_length <= 4000"
        jsonb widgets "NOT NULL default []"
        jsonb booking_summary "nullable"
    }
    conversation_summaries {
        uuid id PK "default gen_random_uuid()"
        uuid conversation_id FK "NOT NULL, UK"
        text summary "NOT NULL, CHECK char_length <= 2000"
        uuid summarized_until_message_id FK "nullable"
        int version "NOT NULL default 1"
    }
    booking_sessions {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "nullable, index (user_id, status)"
        uuid conversation_id FK "NOT NULL, index"
        text movie_id FK "nullable"
        uuid show_id FK "nullable"
        text theatre_id "NOT NULL default QuickShow Cinema Main"
        int seat_count "NOT NULL default 0"
        text_arr selected_seats "NOT NULL default empty"
        booking_session_status status "NOT NULL default browsing"
        int version "NOT NULL default 1, optimistic lock"
        timestamptz expires_at "partial index where not null, swept by cron"
    }
    agent_events {
        uuid id PK "default gen_random_uuid(); no updated_at"
        uuid conversation_id FK "NOT NULL, index (conversation_id, created_at)"
        uuid message_id FK "nullable"
        agent_event_type type "NOT NULL"
        text tool_name "nullable"
        agent_event_status status "NOT NULL default pending"
        text message "nullable"
        jsonb metadata "NOT NULL default {}"
        timestamptz started_at "nullable"
        timestamptz completed_at "nullable"
        int duration_ms "nullable"
    }
    memories {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "NOT NULL, index (user_id, type), index (user_id, created_at desc)"
        uuid conversation_id FK "nullable"
        memory_type type "NOT NULL default preference"
        text content "NOT NULL"
        data_source source "NOT NULL default explicit"
        uuid source_message_id FK "nullable"
        real confidence "NOT NULL default 1, CHECK 0..1"
        real importance "NOT NULL default 0.5, CHECK 0..1"
        vector embedding "nullable, HNSW cosine index (dim: Q3)"
        jsonb metadata "NOT NULL default {}"
    }
    user_preferences {
        uuid id PK "default gen_random_uuid()"
        uuid user_id FK "NOT NULL"
        text key "NOT NULL; UK (user_id, key)"
        jsonb value "NOT NULL"
        data_source source "NOT NULL default explicit"
        real confidence "NOT NULL default 1"
    }
    ai_usage {
        text month PK "CHECK matches YYYY-MM"
        numeric spent_usd "NOT NULL default 0, numeric(12,6)"
        timestamptz updated_at "NOT NULL"
    }
```

`idempotency_keys` (optional phase 2) is standalone and omitted from the diagram: PK `key`, `request_hash`, `status`, `response_status`, `response_body jsonb`, `expires_at` (indexed).

## 2. Enum types

```mermaid
classDiagram
    class user_role { user admin }
    class booking_status { PENDING PAYMENT_PENDING CONFIRMED FAILED CANCELLED REFUND_PENDING REFUNDED }
    class reservation_status { PENDING HELD CONFIRMED EXPIRED CANCELLED }
    class message_role { user assistant }
    class booking_session_status { browsing movie_selected show_selected availability_checked seats_selected review confirmed cancelled expired }
    class agent_event_type { tool_start tool_success tool_error agent_status }
    class agent_event_status { pending running success error }
    class memory_type { preference fact interest episode conversation_insight }
    class data_source { explicit inferred system }
```

Note: `agent_event_type` values in the DB are `tool:start`, `tool:success`, `tool:error`, `agent:status` (colons are not valid in the diagram's class members).

## 3. Constraint catalogue

| Table | Kind | Definition |
|---|---|---|
| users | UNIQUE | `lower(email)` |
| movie_genres | PK | `(movie_id, genre_id)` |
| user_favorites | PK | `(user_id, movie_id)` |
| show_seats | PK | `(show_id, seat_id)`: one confirmed owner per seat per show |
| reservations | UNIQUE (partial) | `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL` |
| conversation_summaries | UNIQUE | `conversation_id` (one summary per conversation) |
| user_preferences | UNIQUE | `(user_id, key)` |
| messages | CHECK | `char_length(content) <= 4000` |
| conversation_summaries | CHECK | `char_length(summary) <= 2000` |
| memories | CHECK | `confidence BETWEEN 0 AND 1 AND importance BETWEEN 0 AND 1` |
| ai_usage | CHECK | `month ~ '^\d{4}-\d{2}$'` |

## 4. Foreign-key delete behaviour

| Child.column | Parent | ON DELETE | Why |
|---|---|---|---|
| user_favorites.user_id / movie_id | users / movies | CASCADE | pure link rows |
| movie_genres.movie_id | movies | CASCADE | pure link rows |
| movie_genres.genre_id | genres | RESTRICT | do not lose catalogue tags silently |
| shows.movie_id | movies | RESTRICT | shows with bookings must keep their movie |
| show_seats.show_id | shows | CASCADE | seat rows meaningless without show |
| show_seats.booking_id | bookings | CASCADE | cancel booking frees seats |
| show_seats.user_id | users | RESTRICT | financial record |
| bookings.user_id / show_id | users / shows | RESTRICT | financial record, audit trail (ADR-002) |
| reservations.user_id / show_id | users / shows | RESTRICT | same |
| conversations.user_id | users | SET NULL | keep chat as guest chat |
| messages.conversation_id | conversations | CASCADE | |
| conversation_summaries.conversation_id | conversations | CASCADE | |
| conversation_summaries.summarized_until_message_id | messages | SET NULL | |
| booking_sessions.conversation_id | conversations | CASCADE | |
| booking_sessions.user_id / movie_id / show_id | users / movies / shows | SET NULL | session is transient |
| agent_events.conversation_id | conversations | CASCADE | |
| agent_events.message_id | messages | SET NULL | |
| memories.user_id | users | CASCADE | privacy: delete user, delete memories |
| memories.conversation_id / source_message_id | conversations / messages | SET NULL | memory outlives chat |
| user_preferences.user_id | users | CASCADE | privacy |

## 5. Index catalogue

| Index | Table | Columns | Type / predicate | Serves |
|---|---|---|---|---|
| movies_title_idx | movies | title | btree | title search |
| movie_genres_genre_idx | movie_genres | genre_id | btree | filter by genre |
| shows_starts_at_idx | shows | starts_at | btree | upcoming shows |
| shows_movie_starts_idx | shows | movie_id, starts_at | btree | dates for a movie |
| show_seats_booking_idx | show_seats | booking_id | btree | free seats on cancel |
| bookings_user_created_idx | bookings | user_id, created_at | btree | user history, context builder |
| bookings_show_idx | bookings | show_id | btree | per-show reporting |
| bookings_pending_expiry_idx | bookings | expires_at | partial: status in (PENDING, PAYMENT_PENDING) | expiry sweeper |
| reservations_show_status_idx | reservations | show_id, status | btree | availability |
| reservations_held_expiry_idx | reservations | expires_at | partial: status = HELD | expiry sweeper |
| conversations_user_active_idx | conversations | user_id, is_active, updated_at desc | btree | active chat lookup |
| messages_conv_created_idx | messages | conversation_id, created_at desc | btree | last N messages |
| booking_sessions_conv_idx | booking_sessions | conversation_id | btree | session by conversation |
| booking_sessions_user_status_idx | booking_sessions | user_id, status | btree | active session by user |
| booking_sessions_expiry_idx | booking_sessions | expires_at | partial: not null | TTL sweeper |
| agent_events_conv_created_idx | agent_events | conversation_id, created_at | btree | event stream replay |
| memories_user_type_idx | memories | user_id, type | btree | typed recall |
| memories_user_created_idx | memories | user_id, created_at desc | btree | recent memories |
| memories_embedding_hnsw | memories | embedding | hnsw, vector_cosine_ops | semantic search |
| idempotency_expires_idx | idempotency_keys | expires_at | btree | cleanup |
