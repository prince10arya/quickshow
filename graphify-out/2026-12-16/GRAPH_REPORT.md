# Graph Report - quickshow  (2026-12-15)

## Corpus Check
- 326 files · ~276,089 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1777 nodes · 3550 edges · 182 communities (108 shown, 74 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 21 edges (avg confidence: 0.66)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b60408b5`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Client App Shell
- Server Errors & Agent Events
- Admin API & Axios
- Booking Assistant UI
- ADRs & Rationale
- App Context & Auth
- Server Config & Chat
- Chat Controller
- Server Dependencies
- Client Dependencies
- Agent Architecture Docs
- Chat Message Rendering
- Stripe Webhooks & DB
- App Error Classes
- Domain Event Bus
- MCP Service Deps
- Booking Session Service
- Memory Model & Vectors
- Show & Conflict
- Booking Service
- State Machines
- Booking Controller
- User Preferences
- Cookie Consent Tests
- Session Repository
- Context Retrieval
- In-Memory Event Bus
- Booking Context
- Mock Session Repo
- Context Builder
- Memory Extractor
- Mock Memory Repo
- Mock Message Repo
- Vercel Config A
- Context Serializer
- Mock Preference Repo
- Mock Summary Repo
- Vercel Config B
- Client README & Docker
- Vercel Rewrites
- Client HTML
- Config
- tools.test.ts
- mcp-client.ts
- context.builder.ts
- chat.controller.ts
- agent-memory.test.ts
- chat-stream-handler.test.ts
- QuickShow — Production-Grade Agent Memory Architecture
- auth.middleware.ts
- validate.middleware.ts
- memory.extractor.ts
- App.jsx
- agent.factory.ts
- scripts
- app.ts
- reservations.controller.ts
- idempotency.repository.ts
- Task list: MongoDB → PostgreSQL
- QuickShow — Seat State Machine Specification
- expiry.jobs.ts
- context.types.ts
- shows.routes.ts
- QuickShow — AI Agent & Tool Execution Architecture
- auth.controller.ts
- BookingContext
- date.utils.ts
- IdempotencyService
- TypeScript + Postgres migration: shared brief (read first)
- QuickShow — Event-Driven Architecture Specification
- users.routes.ts
- Implementation Plan: MongoDB → PostgreSQL (Drizzle)
- QuickShow — Booking State Machine Specification
- QuickShow — Concurrency & High-Contention Strategy
- ADR-001: Modular Monolith Architecture
- ADR-002: Durable Database as the Source of Truth
- ADR-003: Redis Atomic Seat Holds with TTL
- ADR-004: End-to-End Idempotency for Mutation APIs and Webhooks
- ADR-005: Decoupled Event-Driven Domain Notifications
- ADR-006: AI Agent and Transactional Domain Boundary
- ADR-007: Tiered Agent Memory Architecture & State Separation
- QuickShow — Production Observability & Telemetry
- QuickShow — Reservation & Seat Hold Lifecycle
- QuickShow — Target Modular Monolith Architecture
- EventBus
- chat-architecture.test.ts
- QuickShow — Caching Strategy
- SeatLayout.jsx
- AddShow.jsx
- utils.test.ts
- CLAUDE.md
- BookingContext / BookingFlowStatus
- Domain Separation Invariant
- Mutating Tools (hold_seats, confirm_booking, cancel_booking)
- Read-Only Tools
- BookingSession State Machine
- ContextBuilder & Intent-Aware Retrieval
- ContextSerializer & Token Bounding
- LLM memory is context, MongoDB state is truth
- Optimistic Concurrency Control (version field)
- Seven MongoDB Memory Collections
- Booking States (PENDING, PAYMENT_PENDING, CONFIRMED, FAILED, REFUND_PENDING, REFUNDED, CANCELLED)
- Double Webhook Protection
- Cache-Aside with TTL and Event-Driven Purge
- Durable DB Conditional Atomic Update
- MemorySeatHoldStore Fallback
- Atomic Multi-Seat Redis Lua Hold
- Token Budget Governance (budget.service.js)
- Idempotency Engine
- MCP Tools Service (:3002)
- Recommended Migration Sequence (8 phases)
- Reservation Domain & Expiration
- Seat State Machine (AVAILABLE, HELD, BOOKED)
- SSE Chat Streaming
- Rationale: avoid microservices overhead, avoid tangled monolith
- Rationale: Redis is ephemeral and can lose data; bookings need durable audit
- Rationale: absorb contention spikes without DB row locks
- Rationale: retries from clients and Stripe would cause duplicate bookings/charges
- BookingConfirmed event
- Rationale: avoid blocking checkout and failure cascades; Kafka overkill
- Rationale: LLM non-determinism, prompt injection, hallucinated transactions
- agent_events SSE observability
- Conversation Memory (messages, conversation_summaries)
- LLM memory is context; MongoDB application state is truth
- Personal Memory (user_preferences, memories, MemoryVectorStore)
- Strict User Scoping of memory queries
- Working Memory (booking_sessions)
- DomainEvent Contract & Core Events
- IEventBus / InMemoryEventBus
- Outbox Pattern (Redis Streams / Kafka)
- Correlation Headers (X-Request-ID, X-Correlation-ID, X-Session-ID)
- Key Metrics (contention, conversion, expiry, payment latency, agent tool latency)
- Structured Logging Standard
- CONCURRENCY_CONFLICT_REFUND_REQUIRED automated refund
- Six Payment Failure Scenarios and Recovery
- Idempotency Ledger (idempotency_keys)
- Background Reconciliation Cron
- Stripe Webhook Processing
- holdSeats command (idempotent, atomic Lua hold)
- Reservation domain model (PENDING/HELD/CONFIRMED/EXPIRED/CANCELLED)
- Reservation Safety Invariants (revalidation, all-or-nothing, audit preservation)
- suggestContiguousSeats (non-locking recommendation)
- AVAILABLE seat state
- BOOKED seat state
- Database Durable Invariant (conditional update / unique constraint)
- Dual Expiration Layer (passive + active reaper)
- HELD seat state
- Redis Atomic Seat Hold (Lua SET NX PX)
- AI Agent Layer (Concierge, LangChain orchestrator)
- API / BFF Gateway
- Domain Modules (catalog, shows, inventory, reservation, booking, payment, ticket, events, agent)
- In-Memory Event Bus (DomainEvent pub/sub)
- Key Architectural Invariants (LLM separation, two-tier holds, idempotency, async non-critical path)
- Bug report: user is logged out when the page is refreshed
- test-db.ts
- memory.repository.ts
- chat-fixtures.ts
- package.json
- scripts
- chat-http.test.ts
- load
- stream-events.ts
- shows.test.ts
- date.utils.ts
- seat.utils.ts
- error-http.test.ts
- seat-state-machine.ts
- origin-guard.middleware.ts
- auth-cookie.ts
- MovieDetails.jsx
- chat.errors.ts
- idempotency.middleware.ts
- vercelRewrites.test.js

## God Nodes (most connected - your core abstractions)
1. `ApiError` - 46 edges
2. `useAppContext()` - 41 edges
3. `startTestDb()` - 26 edges
4. `TestDb` - 25 edges
5. `db` - 24 edges
6. `toDate()` - 24 edges
7. `Logger` - 22 edges
8. `DbExecutor` - 21 edges
9. `compilerOptions` - 16 edges
10. `Env` - 16 edges

## Surprising Connections (you probably didn't know these)
- `MovieCard()` --calls--> `timeFormat()`  [EXTRACTED]
  client/src/components/MovieCard.jsx → client/src/lib/timeFormat.js
- `createApp()` --indirect_call--> `globalErrorHandler()`  [INFERRED]
  server/src/app.ts → server/src/middlewares/error.middleware.ts
- `showRef()` --calls--> `isUuid()`  [EXTRACTED]
  server/src/modules/booking-sessions/booking-session.repository.ts → server/src/utils/uuid.ts
- `toRecord()` --calls--> `toDate()`  [EXTRACTED]
  server/src/modules/idempotency/idempotency.repository.ts → server/src/utils/pg-values.ts
- `HeroSection()` --calls--> `timeFormat()`  [EXTRACTED]
  client/src/components/HeroSection.jsx → client/src/lib/timeFormat.js

## Import Cycles
- None detected.

## Communities (182 total, 74 thin omitted)

### Community 0 - "Client App Shell"
Cohesion: 0.15
Nodes (15): App(), BookingAssistant, ChatLauncher(), FeatureSections(), HeroSection(), prefersReducedMotion(), Navbar(), TrailerSection() (+7 more)

### Community 1 - "Server Errors & Agent Events"
Cohesion: 0.16
Nodes (8): auth, CheckoutSessionInput, seedCatalog(), MIGRATIONS_DIR, revivePool(), startTestDb(), TestDb, makeService()

### Community 2 - "Admin API & Axios"
Cohesion: 0.06
Nodes (71): app, closeMcpSessions(), createApp(), createMcpServer(), errorMessage(), McpSession, sessions, CHAT_CONFIG (+63 more)

### Community 3 - "Booking Assistant UI"
Cohesion: 0.09
Nodes (33): selectActivities(), selectAgentStatus(), selectCurrentActivity(), selectThinkingSteps(), getStepIndex(), selectCompletedSteps(), selectCurrentBookingStep(), STEP_METADATA (+25 more)

### Community 4 - "ADRs & Rationale"
Cohesion: 0.18
Nodes (10): 1. Overview, 2. Failure Scenarios and Recovery Strategies, 3. Idempotent Webhook Processing Flowchart, QuickShow — Payment Failure & Anomaly Handling, Scenario 1: Payment Succeeds, Booking Succeeds, Scenario 2: Payment Fails or Cancelled by User, Scenario 3: Payment Times Out (Network Disconnection), Scenario 4: Payment Succeeds, but QuickShow Server Crashes Before Processing (+2 more)

### Community 5 - "App Context & Auth"
Cohesion: 0.10
Nodes (28): AppContext, AppProvider(), api, authLogin(), authLogout(), authMe(), authRegister(), useAppDispatch() (+20 more)

### Community 6 - "Server Config & Chat"
Cohesion: 0.06
Nodes (55): Database, db, DbExecutor, adminController, AdminBookingRow, adminRepository, AdminShowRow, adminService (+47 more)

### Community 7 - "Chat Controller"
Cohesion: 0.09
Nodes (29): RETURNING, SELECT_FROM_CTE, SessionRow, showRef(), TERMINAL_SQL, asId(), asNonEmptyString(), asSeatList() (+21 more)

### Community 8 - "Server Dependencies"
Cohesion: 0.09
Nodes (22): dependencies, axios, bcryptjs, @clerk/express, cloudinary, cookie-parser, cors, dotenv (+14 more)

### Community 9 - "Client Dependencies"
Cohesion: 0.05
Nodes (37): dependencies, axios, framer-motion, keen-slider, lucide-react, @phosphor-icons/react, react, react-dom (+29 more)

### Community 10 - "Agent Architecture Docs"
Cohesion: 0.11
Nodes (18): 1. Repository Structure & Workspace, 2. Frontend Architecture, 3. Backend Architecture & API Routes, 4. Database Schema & ORM Layer, 5. Authentication & Security, 6. AI Agent Implementation & Tool Execution Flow, 7. Observability, Logging & Error Handling, Architectural Risks & Technical Debt (+10 more)

### Community 11 - "Chat Message Rendering"
Cohesion: 0.11
Nodes (16): ChatMessageMarkdown, MarkdownComponents, QuickPrompts(), SUGGESTIONS, BookingTicketWidget(), formatShowDateTime(), GenreChipsWidget(), POPULAR_GENRES (+8 more)

### Community 12 - "Stripe Webhooks & DB"
Cohesion: 0.12
Nodes (15): UsageMessage, openSseStream(), SseWriter, AgentRunInput, BookingSummaryWidget, ChatStreamEvent, DoneEvent, GenerativeWidget (+7 more)

### Community 13 - "App Error Classes"
Cohesion: 0.67
Nodes (3): Captured, mockResponse(), runError()

### Community 14 - "Domain Event Bus"
Cohesion: 0.18
Nodes (4): HoldAttempt, SeatHold, SeatHoldStore, ADR-0003

### Community 15 - "MCP Service Deps"
Cohesion: 0.07
Nodes (28): dependencies, cors, dotenv, drizzle-orm, express, @modelcontextprotocol/sdk, pg, tsx (+20 more)

### Community 16 - "Booking Session Service"
Cohesion: 0.11
Nodes (31): bookingsTable, reservationsTable, showSeatsTable, ADR-0003, genresTable, movieGenresTable, moviesTable, showsTable (+23 more)

### Community 17 - "Memory Model & Vectors"
Cohesion: 0.18
Nodes (8): MovieDetails, movieDetailsSchema, popularMovieSchema, providerGet(), toNewMovie(), createUsersService(), ApiError, CodeWithStatus

### Community 18 - "Show & Conflict"
Cohesion: 0.13
Nodes (20): assertBookingTransition(), BookingStatus, isOpenBookingStatus(), isValidBookingTransition(), NextBookingStatus, OpenBookingStatus, BookingRow, bookingsRepository (+12 more)

### Community 19 - "Booking Service"
Cohesion: 0.15
Nodes (13): devDependencies, drizzle-kit, @electric-sql/pglite, @electric-sql/pglite-pgvector, @electric-sql/pglite-socket, nodemon, tsx, @types/cookie-parser (+5 more)

### Community 20 - "State Machines"
Cohesion: 0.17
Nodes (17): describe(), globalErrorHandler(), logContext(), chainOf(), ErrorLike, fromHttpError(), fromPostgres(), fromStripe() (+9 more)

### Community 21 - "Booking Controller"
Cohesion: 0.10
Nodes (24): embeddingParam(), MEMORY_COLUMNS, MemoryRow, toMemory(), toScoredMemory(), CreateMemoryInput, createMemorySchema, DATA_SOURCES (+16 more)

### Community 22 - "User Preferences"
Cohesion: 0.20
Nodes (12): globalEventBus, textArray(), COLUMNS, DetailRow, ReservationRow, reservationsRepository, CreateReservationInput, ExpiredReservation (+4 more)

### Community 24 - "Session Repository"
Cohesion: 0.13
Nodes (17): chatConversationService, cleanHistory(), MESSAGE_ROLES, BudgetPort, ChatService, ChatServiceDeps, errorMessage(), toLegacyBookingState() (+9 more)

### Community 25 - "Context Retrieval"
Cohesion: 0.33
Nodes (6): AnyDomainEvent, DomainEvent, DomainEventMap, DomainEventName, EventHandler, Unsubscribe

### Community 26 - "In-Memory Event Bus"
Cohesion: 0.24
Nodes (16): agentEventRepository, AgentStreamEvent, asString(), chunkText(), extractJsonPayload(), isRecord(), parseAgentEvent(), toUsageMessage() (+8 more)

### Community 27 - "Booking Context"
Cohesion: 0.17
Nodes (6): shortUser(), MemoryRepositoryPort, MemoryVectorStorePort, ScoredMemory, MemoryVectorStore, VectorSearchRepository

### Community 28 - "Mock Session Repo"
Cohesion: 0.06
Nodes (62): toSession(), toRecord(), COLUMNS, dateOrNull(), EventRow, toRecord(), asString(), conversationSummaryService (+54 more)

### Community 29 - "Context Builder"
Cohesion: 0.13
Nodes (13): assets, dummyBookingData, dummyCastsData, dummyDashboardData, dummyDateTimeData, dummyShowsData, dummyTrailers, Navbar() (+5 more)

### Community 30 - "Memory Extractor"
Cohesion: 0.19
Nodes (10): inventoryRepository, ALL_SEATS_FLAT, InventoryService, ALL_SEAT_IDS, HoldSeatsInput, HoldSeatsResult, SEAT_ROWS, SeatId (+2 more)

### Community 31 - "Mock Memory Repo"
Cohesion: 0.15
Nodes (13): aiUsageRepository, budgetExceeded(), calculateCostUsd(), currentMonthKey(), reserveBudget(), settleBudget(), CHAT_CONFIG, ChatConfig (+5 more)

### Community 32 - "Mock Message Repo"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noFallthroughCasesInSwitch (+9 more)

### Community 33 - "Vercel Config A"
Cohesion: 0.50
Nodes (3): builds, routes, version

### Community 34 - "Context Serializer"
Cohesion: 0.17
Nodes (11): Authentication: server-side sessions, Behavior notes, Cookie attributes, Costs, CSRF, Decision, Deployment: keep the cookie first-party, Files (+3 more)

### Community 35 - "Mock Preference Repo"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noFallthroughCasesInSwitch (+9 more)

### Community 36 - "Mock Summary Repo"
Cohesion: 0.26
Nodes (5): ConversationSummaryService, ConversationSummaryServiceDeps, ConversationSummaryRecord, ConversationSummaryRepositoryPort, MessageRepositoryPort

### Community 37 - "Vercel Config B"
Cohesion: 0.50
Nodes (3): builds, routes, version

### Community 38 - "Client README & Docker"
Cohesion: 0.50
Nodes (3): Expanding the ESLint configuration, React + Vite, docker-compose.yml (client dev container)

### Community 47 - "Config"
Cohesion: 0.12
Nodes (14): 1. Source inventory (Mongo → Postgres), 2. Design decisions, 3. Drizzle schema (proposed), 4. Query-shape review (database-optimizer lens), 5. Raw-SQL conventions for the repository phase (raw-sql-query lens), 6. Data migration, 7. Open questions (need your decision), PostgreSQL Schema Design (MongoDB → PostgreSQL, Drizzle ORM) (+6 more)

### Community 48 - "tools.test.ts"
Cohesion: 0.24
Nodes (11): GENRES, hoursFromNow(), occupySeats(), quote(), seedCatalog(), SeedMovie, seedShow(), MIGRATIONS_DIR (+3 more)

### Community 49 - "mcp-client.ts"
Cohesion: 0.38
Nodes (3): createDomainEvent(), ReservationService, ReservationRecord

### Community 50 - "context.builder.ts"
Cohesion: 0.14
Nodes (20): bookingSessionRepository, conversationSummaryRepository, BuildContextParams, ContextBuilder, ContextBuilderDeps, shortUser(), ContextRepository, PastBookingRow (+12 more)

### Community 51 - "chat.controller.ts"
Cohesion: 0.15
Nodes (10): chatService, ChatController, ChatMessageBody, chatMessageBodySchema, chatMessageSchemas, ConversationQuery, conversationQuerySchema, getConversationSchemas (+2 more)

### Community 52 - "agent-memory.test.ts"
Cohesion: 0.13
Nodes (4): SummarizableMessage, FakeMessageRepo, FakeSummaryRepo, StoredMessage

### Community 53 - "chat-stream-handler.test.ts"
Cohesion: 0.12
Nodes (7): AgentContext, AgentEmittedEvent, BookingSession, CreateAgentEventInput, Harness, StreamHandlerDeps, StreamingAgent

### Community 54 - "QuickShow — Production-Grade Agent Memory Architecture"
Cohesion: 0.13
Nodes (14): 1. Architectural Invariant, 2. Seven MongoDB Collections & Tiers, 3. Booking Session State Machine & Optimistic Concurrency, 4. Context Builder & Intent-Aware Retrieval, 5. Context Serialization & Token Bounding, 6. Preferences Precedence & Extraction, 7. Semantic Memory & Vector Search Abstraction, 8. Observability & Structured Logs (+6 more)

### Community 55 - "auth.middleware.ts"
Cohesion: 0.46
Nodes (5): showsController, addShowSchemas, getShowSchemas, showDate, showTime

### Community 56 - "validate.middleware.ts"
Cohesion: 0.22
Nodes (9): LOCATIONS, Output, RouteSchemas, Validated, confirmDummyPayment, createBooking, getOccupiedSeats, bookingsRouter (+1 more)

### Community 57 - "memory.extractor.ts"
Cohesion: 0.16
Nodes (11): ExtractParams, MemoryExtractorDeps, NOISE_WORDS, PreferenceRule, RULES, MemoryRepository, ExtractedPreference, MEMORY_TYPE (+3 more)

### Community 58 - "App.jsx"
Cohesion: 0.46
Nodes (5): CookieConsentToast(), Footer(), getStoredCookiePreferences(), openCookieSettings(), saveCookiePreferences()

### Community 59 - "agent.factory.ts"
Cohesion: 0.18
Nodes (15): AgentInputMessage, AgentStreamOptions, BookingConciergeAgent, buildNvidiaModel(), buildOllamaModel(), BuiltModel, ChatProvider, CreateAgentOptions (+7 more)

### Community 60 - "scripts"
Cohesion: 0.17
Nodes (11): devDependencies, pm2, name, private, scripts, delete, logs, restart (+3 more)

### Community 61 - "app.ts"
Cohesion: 0.11
Nodes (19): inngest, app, createApp(), inngest, functions, purgeIdempotencyKeys, purgeLoginSessions, sweepExpired (+11 more)

### Community 62 - "reservations.controller.ts"
Cohesion: 0.11
Nodes (22): parseClientOrigins(), closeDb(), connectDb(), pool, Transaction, booleanString, Env, envSchema (+14 more)

### Community 63 - "idempotency.repository.ts"
Cohesion: 0.15
Nodes (8): COLUMNS, idempotencyRepository, IdempotencyRow, toRecord(), IdempotencyService, AcquireResult, IdempotencyRecord, IdempotencyStatus

### Community 64 - "Task list: MongoDB → PostgreSQL"
Cohesion: 0.18
Nodes (10): Checkpoint: agent chat flow passes `modular.chat.test.js`, `agentMemory.test.js`, Checkpoint: booking flow works end to end on pg, existing tests pass, Checkpoint: schema applies cleanly to an empty local DB, Phase 0: Gate, Phase 1: Foundation (blocked by T0), Phase 2: Catalog, seats, booking, Phase 3: Chat and memory, Phase 4: Seed and cleanup (+2 more)

### Community 65 - "QuickShow — Seat State Machine Specification"
Cohesion: 0.22
Nodes (8): 1. Overview, 2. State Definitions, 3. State Transition Diagram, 4. Transition Rules & Invariants, 5. Concurrency & Atomicity Strategy, 6. Expiration & Cleanup Mechanism, QuickShow — Seat State Machine Specification, Strict Invalid Transitions

### Community 66 - "expiry.jobs.ts"
Cohesion: 0.47
Nodes (5): call(), cookieFrom(), credentials, json, register()

### Community 68 - "shows.routes.ts"
Cohesion: 0.29
Nodes (9): attachSession, optionalProtect, protect(), protectAdmin, requireAdmin(), validate(), adminRouter, createChatRouter() (+1 more)

### Community 69 - "QuickShow — AI Agent & Tool Execution Architecture"
Cohesion: 0.25
Nodes (7): 1. Domain Separation Invariant, 2. Tool Classification: Read-Only vs. Mutating, 3. Structured Booking Context (Workflow State), 4. Production Agent Memory Architecture, Mutating Tools (Side Effects / Transactional Guardrails), QuickShow — AI Agent & Tool Execution Architecture, Read-Only Tools (Safe for Unprompted Execution)

### Community 70 - "auth.controller.ts"
Cohesion: 0.17
Nodes (14): authController, email, LoginBody, loginSchemas, RegisterBody, registerSchemas, authService, LoginResult (+6 more)

### Community 71 - "BookingContext"
Cohesion: 0.29
Nodes (4): BOOKING_FLOW_STATUS, BookingContext, BookingContextData, BookingFlowStatus

### Community 73 - "IdempotencyService"
Cohesion: 0.50
Nodes (3): exec(), registerUser(), sessionRow()

### Community 74 - "TypeScript + Postgres migration: shared brief (read first)"
Cohesion: 0.25
Nodes (7): Conventions, Final report (keep it short), Foundation already written (lead), Hard rules, Mount contract (src/app.ts already imports these exact names/paths; create them), Tests, TypeScript + Postgres migration: shared brief (read first)

### Community 75 - "QuickShow — Event-Driven Architecture Specification"
Cohesion: 0.29
Nodes (6): 1. Motivation, 2. Event Model & Contract, 3. EventBus Interface, Core Domain Events, In-Memory Adapter with Outbox Extensibility, QuickShow — Event-Driven Architecture Specification

### Community 76 - "users.routes.ts"
Cohesion: 0.20
Nodes (9): Chat, Error handling, Goal, Logging, Process level, Response shape, Tests, Throwing errors (+1 more)

### Community 77 - "Implementation Plan: MongoDB → PostgreSQL (Drizzle)"
Cohesion: 0.29
Nodes (6): Architecture decisions, Implementation Plan: MongoDB → PostgreSQL (Drizzle), Open questions, Overview, Phases, Risks

### Community 78 - "QuickShow — Booking State Machine Specification"
Cohesion: 0.33
Nodes (5): 1. Overview, 2. Booking State Transitions, 3. State Transition Matrix, 4. Invariants & Rules, QuickShow — Booking State Machine Specification

### Community 79 - "QuickShow — Concurrency & High-Contention Strategy"
Cohesion: 0.33
Nodes (5): 1. The High-Contention Problem, 2. Multi-Layer Concurrency Defense, 3. Atomic Multi-Seat Hold Lua Script, 4. Fallback In-Memory Locking Adapter, QuickShow — Concurrency & High-Contention Strategy

### Community 80 - "ADR-001: Modular Monolith Architecture"
Cohesion: 0.33
Nodes (5): ADR-001: Modular Monolith Architecture, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 81 - "ADR-002: Durable Database as the Source of Truth"
Cohesion: 0.33
Nodes (5): ADR-002: Durable Database as the Source of Truth, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 82 - "ADR-003: Redis Atomic Seat Holds with TTL"
Cohesion: 0.33
Nodes (5): ADR-003: Redis Atomic Seat Holds with TTL, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 83 - "ADR-004: End-to-End Idempotency for Mutation APIs and Webhooks"
Cohesion: 0.33
Nodes (5): ADR-004: End-to-End Idempotency for Mutation APIs and Webhooks, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 84 - "ADR-005: Decoupled Event-Driven Domain Notifications"
Cohesion: 0.33
Nodes (5): ADR-005: Decoupled Event-Driven Domain Notifications, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 85 - "ADR-006: AI Agent and Transactional Domain Boundary"
Cohesion: 0.33
Nodes (5): ADR-006: AI Agent and Transactional Domain Boundary, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 86 - "ADR-007: Tiered Agent Memory Architecture & State Separation"
Cohesion: 0.33
Nodes (5): ADR-007: Tiered Agent Memory Architecture & State Separation, Alternatives Considered, Context, Decision, Trade-offs & Consequences

### Community 87 - "QuickShow — Production Observability & Telemetry"
Cohesion: 0.33
Nodes (5): 1. Overview, 2. Correlation & Tracing Headers, 3. Structured Logging Standard, 4. Key Metrics to Measure, QuickShow — Production Observability & Telemetry

### Community 88 - "QuickShow — Reservation & Seat Hold Lifecycle"
Cohesion: 0.33
Nodes (5): 1. Sequence Overview, 2. End-to-End Sequence Diagram, 3. Reservation Domain Model, 4. Safety Invariants, QuickShow — Reservation & Seat Hold Lifecycle

### Community 89 - "QuickShow — Target Modular Monolith Architecture"
Cohesion: 0.33
Nodes (5): 1. Architectural Philosophy, 2. Logical Target Architecture Diagram, 3. Domain Modules & Internal Boundaries, 4. Key Architectural Invariants, QuickShow — Target Modular Monolith Architecture

### Community 91 - "chat-architecture.test.ts"
Cohesion: 0.33
Nodes (3): chatDir, mcpToolsDir, serverDir

### Community 92 - "QuickShow — Caching Strategy"
Cohesion: 0.40
Nodes (4): 1. Overview, 2. Cache Categorization, 3. Cache Invalidation Patterns, QuickShow — Caching Strategy

### Community 93 - "SeatLayout.jsx"
Cohesion: 0.24
Nodes (8): CheckoutSessionInput, getStripe(), stripeGateway, processEvent(), readBookingId(), ApiErrorOptions, isApiError(), OfOptions

### Community 94 - "AddShow.jsx"
Cohesion: 0.21
Nodes (14): Title(), BlurCircle(), Loading(), dateFormat(), timeFormat(), DashBoard(), ListBookings(), ListShow() (+6 more)

### Community 162 - "Bug report: user is logged out when the page is refreshed"
Cohesion: 0.12
Nodes (15): 1. Summary, 2. How the login is supposed to survive a refresh, 3. Investigation steps, 4. Root cause, 5. Fix, 6. Verification, 7. What you need to do, 8. Limits and notes (+7 more)

### Community 164 - "memory.repository.ts"
Cohesion: 0.44
Nodes (4): EmptyState(), MovieCard(), MovieGrid(), SectionHeader()

### Community 165 - "chat-fixtures.ts"
Cohesion: 0.33
Nodes (7): recoverConnection(), run(), seedConversation(), seedMovie(), seedShow(), seedUser(), repo()

### Community 166 - "package.json"
Cohesion: 0.22
Nodes (8): author, description, keywords, license, main, name, type, version

### Community 167 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, db:check, db:generate, db:migrate, db:studio, dev, start, test (+1 more)

### Community 168 - "chat-http.test.ts"
Cohesion: 0.22
Nodes (5): AgentRunInput, AgentRunResult, auth, json, service

### Community 169 - "load"
Cohesion: 0.29
Nodes (4): AgentRunInput, AgentRunResult, buildService(), UsageMessage

### Community 170 - "stream-events.ts"
Cohesion: 0.33
Nodes (4): cancelReservation, getReservation, holdSeats, requireUserId()

### Community 172 - "date.utils.ts"
Cohesion: 0.36
Nodes (6): dateFormatter, DateInput, formatShowDate(), getRelativeDateLabel(), getTodayDateString(), timeFormatter

### Community 173 - "seat.utils.ts"
Cohesion: 0.29
Nodes (6): getValidated(), requireUserId(), usersController, UpdateFavouriteBody, updateFavouriteSchemas, usersService

### Community 175 - "seat-state-machine.ts"
Cohesion: 0.43
Nodes (6): assertSeatTransition(), isListedTransition(), isValidSeatTransition(), SEAT_STATES, SeatState, SeatTransitionOptions

### Community 176 - "origin-guard.middleware.ts"
Cohesion: 0.43
Nodes (4): originGuard(), originOf(), SAFE_METHODS, ALLOWED

### Community 177 - "auth-cookie.ts"
Cohesion: 0.43
Nodes (4): setSessionCookie(), NodeEnv, sessionCookieClearOptions(), sessionCookieOptions()

### Community 178 - "MovieDetails.jsx"
Cohesion: 0.47
Nodes (4): DateSelect(), YouMayLike(), languageName(), MovieDetails()

### Community 179 - "chat.errors.ts"
Cohesion: 0.60
Nodes (5): labelOf(), messageOf(), toChatApiError(), toStreamErrorEvent(), StreamErrorEvent

### Community 180 - "idempotency.middleware.ts"
Cohesion: 0.83
Nodes (3): idempotencyMiddleware(), readKey(), recordResponse()

## Knowledge Gaps
- **598 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+593 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **74 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `Server Dependencies` to `app.ts`, `package.json`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Why does `inngest` connect `app.ts` to `Server Dependencies`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Why does `ApiError` connect `Memory Model & Vectors` to `Server Config & Chat`, `Chat Controller`, `Show & Conflict`, `State Machines`, `Booking Controller`, `User Preferences`, `Mock Session Repo`, `Memory Extractor`, `Mock Memory Repo`, `stream-events.ts`, `seat.utils.ts`, `seat-state-machine.ts`, `origin-guard.middleware.ts`, `chat.errors.ts`, `idempotency.middleware.ts`, `validate.middleware.ts`, `agent.factory.ts`, `reservations.controller.ts`, `shows.routes.ts`, `auth.controller.ts`, `SeatLayout.jsx`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _605 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Admin API & Axios` be split into smaller, more focused modules?**
  _Cohesion score 0.05519759450171821 - nodes in this community are weakly interconnected._
- **Should `Booking Assistant UI` be split into smaller, more focused modules?**
  _Cohesion score 0.08672699849170437 - nodes in this community are weakly interconnected._
- **Should `App Context & Auth` be split into smaller, more focused modules?**
  _Cohesion score 0.09743589743589744 - nodes in this community are weakly interconnected._