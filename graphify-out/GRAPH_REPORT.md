# Graph Report - quickshow  (2026-12-16)

## Corpus Check
- 378 files · ~327,533 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2197 nodes · 4731 edges · 194 communities (122 shown, 72 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 51 edges (avg confidence: 0.71)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `1187d347`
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
- validate.middleware.ts
- App.jsx
- agent.factory.ts
- scripts
- app.ts
- reservations.controller.ts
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
- auth.middleware.ts
- chat-architecture.test.ts
- QuickShow — Caching Strategy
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
- preference-signal.parser.ts
- memory.repository.ts
- chat.schema.ts
- package.json
- scripts
- chat-http.test.ts
- load
- stream-events.ts
- InMemoryEventBus
- auth.test.ts
- seat.utils.ts
- error-http.test.ts
- TemporaryPreferenceInput
- preference-extractor.test.ts
- MovieDetails.jsx
- users.routes.ts
- vercelRewrites.test.js
- date.utils.ts
- RecommendationEventRepositoryPort
- shows.routes.ts
- seat.utils.ts
- preference.routes.ts
- idempotency.test.ts
- preference-http.test.ts
- shows.repository.ts
- memory.repository.ts
- evidence-classifier.ts
- booking-session.repository.ts
- preference-tool-args.ts
- context.serializer.ts
- api-error.ts
- BookingSlots
- preference-confidence.test.ts
- evidence-classifier.test.ts

## God Nodes (most connected - your core abstractions)
1. `ApiError` - 50 edges
2. `useAppContext()` - 41 edges
3. `db` - 30 edges
4. `toDate()` - 30 edges
5. `startTestDb()` - 30 edges
6. `TestDb` - 29 edges
7. `DbExecutor` - 27 edges
8. `Logger` - 26 edges
9. `AppProvider()` - 17 edges
10. `formatMoney()` - 17 edges

## Surprising Connections (you probably didn't know these)
- `ShowtimesWidget()` --indirect_call--> `show()`  [INFERRED]
  client/src/components/chat/widgets/ShowtimesWidget.jsx → server/scripts/simulate-preference-confidence.ts
- `candidatesFrom()` --indirect_call--> `at()`  [INFERRED]
  server/src/modules/memory/preference-resolver.ts → client/test/adminAnalytics.test.js
- `rankShowsByTime()` --indirect_call--> `show()`  [INFERRED]
  mcp-tools-service/src/utils/preference-ranking.ts → server/scripts/simulate-preference-confidence.ts
- `UpcomingShowsPanel()` --indirect_call--> `show()`  [INFERRED]
  client/src/components/admin/dashboardPanels.jsx → server/scripts/simulate-preference-confidence.ts
- `averageOccupancy()` --indirect_call--> `show()`  [INFERRED]
  client/src/lib/adminAnalytics.js → server/scripts/simulate-preference-confidence.ts

## Import Cycles
- None detected.

## Communities (194 total, 72 thin omitted)

### Community 0 - "Client App Shell"
Cohesion: 0.06
Nodes (76): BookingsChart(), frame(), longDate(), RevenueChart(), shortDate(), TICK, withLabels(), OUTCOME_COLORS (+68 more)

### Community 1 - "Server Errors & Agent Events"
Cohesion: 0.13
Nodes (8): auth, CheckoutSessionInput, seedCatalog(), TestDb, as(), list(), put(), stripe

### Community 2 - "Admin API & Axios"
Cohesion: 0.25
Nodes (14): moviesRepository, formatMovieSummary(), genreNames(), roundedRating(), castName(), topCast(), searchShowsTool, defineTool() (+6 more)

### Community 3 - "Booking Assistant UI"
Cohesion: 0.05
Nodes (48): selectActivities(), selectAgentStatus(), selectCurrentActivity(), selectThinkingSteps(), settleThinkingSteps(), summarizeThinkingSteps(), getStepIndex(), selectCompletedSteps() (+40 more)

### Community 4 - "ADRs & Rationale"
Cohesion: 0.18
Nodes (10): 1. Overview, 2. Failure Scenarios and Recovery Strategies, 3. Idempotent Webhook Processing Flowchart, QuickShow — Payment Failure & Anomaly Handling, Scenario 1: Payment Succeeds, Booking Succeeds, Scenario 2: Payment Fails or Cancelled by User, Scenario 3: Payment Times Out (Network Disconnection), Scenario 4: Payment Succeeds, but QuickShow Server Crashes Before Processing (+2 more)

### Community 5 - "App Context & Auth"
Cohesion: 0.11
Nodes (24): App(), AppContext, AppProvider(), useAppDispatch(), useAppSelector, selectAdminStatus(), selectAuthReady(), selectFavorites() (+16 more)

### Community 6 - "Server Config & Chat"
Cohesion: 0.12
Nodes (22): Database, ImdbClient, movieJsonSql(), showJsonSql(), toMovieResponse(), MovieRow, showsRepository, UpcomingShowTime (+14 more)

### Community 7 - "Chat Controller"
Cohesion: 0.14
Nodes (22): BookingSessionStatus, BOOKING_PROCEDURES, BookingProcedure, BY_ID, checkPreconditions(), evaluateToolCall(), getProcedure(), isTransitionPermitted() (+14 more)

### Community 8 - "Server Dependencies"
Cohesion: 0.09
Nodes (22): dependencies, axios, bcryptjs, @clerk/express, cloudinary, cors, dotenv, drizzle-orm (+14 more)

### Community 9 - "Client Dependencies"
Cohesion: 0.05
Nodes (38): dependencies, axios, framer-motion, keen-slider, lucide-react, @phosphor-icons/react, react, react-dom (+30 more)

### Community 10 - "Agent Architecture Docs"
Cohesion: 0.11
Nodes (18): 1. Repository Structure & Workspace, 2. Frontend Architecture, 3. Backend Architecture & API Routes, 4. Database Schema & ORM Layer, 5. Authentication & Security, 6. AI Agent Implementation & Tool Execution Flow, 7. Observability, Logging & Error Handling, Architectural Risks & Technical Debt (+10 more)

### Community 11 - "Chat Message Rendering"
Cohesion: 0.33
Nodes (5): LEFT_COLS, RIGHT_COLS, ROWS, SeatPickerWidget(), sortSeats()

### Community 12 - "Stripe Webhooks & DB"
Cohesion: 0.11
Nodes (20): UsageMessage, labelOf(), messageOf(), toChatApiError(), toStreamErrorEvent(), openSseStream(), SseWriter, AgentRunInput (+12 more)

### Community 13 - "App Error Classes"
Cohesion: 0.67
Nodes (3): Captured, mockResponse(), runError()

### Community 14 - "Domain Event Bus"
Cohesion: 0.33
Nodes (4): BookingSessionRepositoryPort, BookingSessionService, BookingSession, BookingSessionUpdates

### Community 15 - "MCP Service Deps"
Cohesion: 0.07
Nodes (28): dependencies, cors, dotenv, drizzle-orm, express, @modelcontextprotocol/sdk, pg, tsx (+20 more)

### Community 16 - "Booking Session Service"
Cohesion: 0.06
Nodes (59): bookingsTable, reservationsTable, showSeatsTable, ADR-0003, genresTable, movieGenresTable, moviesTable, showsTable (+51 more)

### Community 17 - "Memory Model & Vectors"
Cohesion: 0.18
Nodes (18): AdminBookingRow, adminRepository, AdminShowRow, AdminServiceDeps, AdminBooking, AdminShow, BookingUser, DashboardData (+10 more)

### Community 18 - "Show & Conflict"
Cohesion: 0.12
Nodes (19): BookingStatus, isOpenBookingStatus(), bookingsRepository, isUniqueViolation(), BookingService, releaseSeats(), BookingRecord, CheckoutSessionInput (+11 more)

### Community 19 - "Booking Service"
Cohesion: 0.15
Nodes (13): devDependencies, drizzle-kit, @electric-sql/pglite, @electric-sql/pglite-pgvector, @electric-sql/pglite-socket, nodemon, tsx, @types/cors (+5 more)

### Community 20 - "State Machines"
Cohesion: 0.17
Nodes (17): ApiErrorDetail, ApiErrorOptions, OfOptions, chainOf(), ErrorLike, fromHttpError(), fromPostgres(), fromStripe() (+9 more)

### Community 21 - "Booking Controller"
Cohesion: 0.27
Nodes (10): AllowedNextStatus, applyCascadeInvalidations(), assertSessionTransition(), checkSessionTransition(), isTerminalStatus(), isValidSessionTransition(), TerminalStatus, TransitionCheck (+2 more)

### Community 22 - "User Preferences"
Cohesion: 0.10
Nodes (19): inngest, inngest, reservationStatusEnum, createDomainEvent(), functions, purgeIdempotencyKeys, recalculatePreferences, sweepExpired (+11 more)

### Community 24 - "Session Repository"
Cohesion: 0.16
Nodes (13): chatConversationService, BudgetPort, ChatService, ChatServiceDeps, errorMessage(), toLegacyBookingState(), TurnOptions, AgentEmittedEvent (+5 more)

### Community 25 - "Context Retrieval"
Cohesion: 0.31
Nodes (7): connect(), currentDir, errorMessage(), mcpServiceDir, stdioServiceScript, toolNames(), withTimeout()

### Community 26 - "In-Memory Event Bus"
Cohesion: 0.29
Nodes (6): kConverter(), AddShow(), formatDay(), formatTime(), nowLocalInput(), pad()

### Community 27 - "Booking Context"
Cohesion: 0.15
Nodes (11): Logger, LogMeta, MemoryRepository, MemoryRetriever, shortUser(), MemoryRepositoryPort, MemoryVectorStorePort, ScoredMemory (+3 more)

### Community 28 - "Mock Session Repo"
Cohesion: 0.10
Nodes (24): BookingRow, COLUMNS, toRecord(), dateOrNull(), toRecord(), COLUMNS, SummaryRow, toRecord() (+16 more)

### Community 29 - "Context Builder"
Cohesion: 0.16
Nodes (8): AdminGateSkeleton(), adminNav, AccountMenu(), Navbar(), SideBar(), Layout(), Login(), NotAuthorized()

### Community 30 - "Memory Extractor"
Cohesion: 0.10
Nodes (14): inventoryRepository, ALL_SEATS_FLAT, InventoryService, ALL_SEAT_IDS, HoldSeatsInput, HoldSeatsResult, SEAT_ROWS, SeatId (+6 more)

### Community 31 - "Mock Memory Repo"
Cohesion: 0.16
Nodes (17): AgentInputMessage, AgentStreamOptions, BookingConciergeAgent, buildNvidiaModel(), buildOllamaModel(), BuiltModel, ChatProvider, CreateAgentOptions (+9 more)

### Community 32 - "Mock Message Repo"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noFallthroughCasesInSwitch (+9 more)

### Community 33 - "Vercel Config A"
Cohesion: 0.50
Nodes (3): builds, routes, version

### Community 34 - "Context Serializer"
Cohesion: 0.33
Nodes (4): findContiguousSeats(), OccupiedSeats, SeatAvailabilityStats, seatIds()

### Community 35 - "Mock Preference Repo"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleResolution, noFallthroughCasesInSwitch (+9 more)

### Community 36 - "Mock Summary Repo"
Cohesion: 0.18
Nodes (9): asString(), conversationSummaryService, summaryMessageRepo, toSummarizable(), ConversationSummaryService, ConversationSummaryServiceDeps, ConversationSummaryRecord, ConversationSummaryRepositoryPort (+1 more)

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
Cohesion: 0.19
Nodes (13): recoverConnection(), run(), seedConversation(), seedMovie(), seedShow(), seedUser(), seedMessage(), makeBooking() (+5 more)

### Community 50 - "context.builder.ts"
Cohesion: 0.18
Nodes (13): conversationSummaryRepository, messageRepository, BuildContextParams, ContextBuilder, ContextBuilderDeps, shortUser(), ContextRepository, PastBooking (+5 more)

### Community 51 - "chat.controller.ts"
Cohesion: 0.14
Nodes (14): optionalProtect, validate(), chatService, ChatController, chatRouter, createChatRouter(), ChatMessageBody, chatMessageBodySchema (+6 more)

### Community 52 - "agent-memory.test.ts"
Cohesion: 0.13
Nodes (4): SummarizableMessage, FakeMessageRepo, FakeSummaryRepo, StoredMessage

### Community 53 - "chat-stream-handler.test.ts"
Cohesion: 0.26
Nodes (4): errorMessage(), MemoryExtractor, shortUser(), UserPreferenceRepositoryPort

### Community 54 - "QuickShow — Production-Grade Agent Memory Architecture"
Cohesion: 0.13
Nodes (14): 1. Architectural Invariant, 2. Seven MongoDB Collections & Tiers, 3. Booking Session State Machine & Optimistic Concurrency, 4. Context Builder & Intent-Aware Retrieval, 5. Context Serialization & Token Bounding, 6. Preferences Precedence & Extraction, 7. Semantic Memory & Vector Search Abstraction, 8. Observability & Structured Logs (+6 more)

### Community 56 - "validate.middleware.ts"
Cohesion: 0.67
Nodes (3): call(), credentials, register()

### Community 58 - "App.jsx"
Cohesion: 0.25
Nodes (11): api, authLogin(), authMe(), authRegister(), clearToken(), getToken(), setToken(), storage() (+3 more)

### Community 59 - "agent.factory.ts"
Cohesion: 0.18
Nodes (8): MovieDetails, movieDetailsSchema, popularMovieSchema, providerGet(), toNewMovie(), createUsersService(), ApiError, CodeWithStatus

### Community 60 - "scripts"
Cohesion: 0.17
Nodes (11): devDependencies, pm2, name, private, scripts, delete, logs, restart (+3 more)

### Community 61 - "app.ts"
Cohesion: 0.29
Nodes (9): createApp(), describe(), globalErrorHandler(), logContext(), notFoundHandler(), requestId(), authRouter, preferenceRouter (+1 more)

### Community 62 - "reservations.controller.ts"
Cohesion: 0.19
Nodes (10): app, closeDb(), connectDb(), EventBus, globalEventBus, closeMcpClient(), inFlight, registerPreferenceLearning() (+2 more)

### Community 64 - "Task list: MongoDB → PostgreSQL"
Cohesion: 0.18
Nodes (10): Checkpoint: agent chat flow passes `modular.chat.test.js`, `agentMemory.test.js`, Checkpoint: booking flow works end to end on pg, existing tests pass, Checkpoint: schema applies cleanly to an empty local DB, Phase 0: Gate, Phase 1: Foundation (blocked by T0), Phase 2: Catalog, seats, booking, Phase 3: Chat and memory, Phase 4: Seed and cleanup (+2 more)

### Community 65 - "QuickShow — Seat State Machine Specification"
Cohesion: 0.22
Nodes (8): 1. Overview, 2. State Definitions, 3. State Transition Diagram, 4. Transition Rules & Invariants, 5. Concurrency & Atomicity Strategy, 6. Expiration & Cleanup Mechanism, QuickShow — Seat State Machine Specification, Strict Invalid Transitions

### Community 66 - "expiry.jobs.ts"
Cohesion: 0.26
Nodes (10): assertBookingTransition(), isValidBookingTransition(), NextBookingStatus, OpenBookingStatus, assertSeatTransition(), isListedTransition(), isValidSeatTransition(), SEAT_STATES (+2 more)

### Community 67 - "context.types.ts"
Cohesion: 0.22
Nodes (8): Authentication: JWT bearer token, CORS, Decision, Files, How it works, Route guards, Token, Trade-offs to know about

### Community 68 - "shows.routes.ts"
Cohesion: 0.20
Nodes (19): agentEventRepository, AgentStreamEvent, asString(), chunkText(), extractJsonPayload(), isRecord(), parseAgentEvent(), toUsageMessage() (+11 more)

### Community 69 - "QuickShow — AI Agent & Tool Execution Architecture"
Cohesion: 0.25
Nodes (7): 1. Domain Separation Invariant, 2. Tool Classification: Read-Only vs. Mutating, 3. Structured Booking Context (Workflow State), 4. Production Agent Memory Architecture, Mutating Tools (Side Effects / Transactional Guardrails), QuickShow — AI Agent & Tool Execution Architecture, Read-Only Tools (Safe for Unprompted Execution)

### Community 70 - "auth.controller.ts"
Cohesion: 0.15
Nodes (19): authController, email, LoginBody, loginSchemas, RegisterBody, registerSchemas, authService, AuthUser (+11 more)

### Community 71 - "BookingContext"
Cohesion: 0.29
Nodes (4): BOOKING_FLOW_STATUS, BookingContext, BookingContextData, BookingFlowStatus

### Community 72 - "date.utils.ts"
Cohesion: 0.16
Nodes (5): idempotencyRepository, IdempotencyService, AcquireResult, IdempotencyRecord, IdempotencyStatus

### Community 73 - "IdempotencyService"
Cohesion: 0.08
Nodes (45): COLUMNS, EventRow, cleanHistory(), CompleteTurnInput, MESSAGE_ROLES, StartTurnInput, StartTurnResult, hasSqlState() (+37 more)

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

### Community 90 - "auth.middleware.ts"
Cohesion: 0.12
Nodes (20): ExtractedPreference, UserPreference, PreferencePolarity, PreferenceStatus, Candidate, candidatesFrom(), ConflictClarification, isTie() (+12 more)

### Community 91 - "chat-architecture.test.ts"
Cohesion: 0.33
Nodes (3): chatDir, mcpToolsDir, serverDir

### Community 92 - "QuickShow — Caching Strategy"
Cohesion: 0.40
Nodes (4): 1. Overview, 2. Cache Categorization, 3. Cache Invalidation Patterns, QuickShow — Caching Strategy

### Community 94 - "AddShow.jsx"
Cohesion: 0.16
Nodes (18): BlurCircle(), BookingAssistant, ChatLauncher(), HeroSection(), prefersReducedMotion(), Loading(), MovieCard(), YouMayLike() (+10 more)

### Community 162 - "Bug report: user is logged out when the page is refreshed"
Cohesion: 0.12
Nodes (15): 1. Summary, 2. How the login is supposed to survive a refresh, 3. Investigation steps, 4. Root cause, 5. Fix, 6. Verification, 7. What you need to do, 8. Limits and notes (+7 more)

### Community 163 - "preference-signal.parser.ts"
Cohesion: 0.10
Nodes (27): ExtractParams, MemoryExtractorDeps, NOISE_WORDS, MemoryWriterPort, PreferenceEventRepositoryPort, MEMORY_TEMPLATES, memoryContent(), retireSupersededMemory() (+19 more)

### Community 164 - "memory.repository.ts"
Cohesion: 0.22
Nodes (10): dummyTrailers, EmptyState(), FeatureSections(), MovieGrid(), SectionHeader(), TrailerSection(), useAppContext(), Favourite() (+2 more)

### Community 165 - "chat.schema.ts"
Cohesion: 0.09
Nodes (40): db, DbExecutor, pool, Transaction, ownerClause(), PastBookingRow, FactsRow, learningFactsRepository (+32 more)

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
Nodes (5): AgentRunInput, AgentRunResult, buildService(), load(), UsageMessage

### Community 170 - "stream-events.ts"
Cohesion: 0.13
Nodes (16): getValidated(), LOCATIONS, Output, RouteSchemas, Validated, confirmDummyPayment, createBooking, getOccupiedSeats (+8 more)

### Community 171 - "InMemoryEventBus"
Cohesion: 0.21
Nodes (7): AnyDomainEvent, DomainEvent, DomainEventMap, DomainEventName, EventHandler, InMemoryEventBus, Unsubscribe

### Community 172 - "auth.test.ts"
Cohesion: 0.12
Nodes (5): registerInput, MIGRATIONS_DIR, revivePool(), startTestDb(), MockRes

### Community 175 - "TemporaryPreferenceInput"
Cohesion: 0.29
Nodes (8): aiUsageRepository, budgetExceeded(), calculateCostUsd(), currentMonthKey(), reserveBudget(), settleBudget(), ChatConfig, load()

### Community 176 - "preference-extractor.test.ts"
Cohesion: 0.15
Nodes (20): SeatRow, seatsRepository, showsRepository, BookingSummary, bookingSummaryTool, BuildSummaryInput, buildVerifiedSummary(), showAvailabilityTool (+12 more)

### Community 178 - "MovieDetails.jsx"
Cohesion: 0.11
Nodes (16): assets, dummyBookingData, dummyCastsData, dummyDashboardData, dummyDateTimeData, dummyShowsData, CookieConsentToast(), DateSelect() (+8 more)

### Community 179 - "users.routes.ts"
Cohesion: 0.19
Nodes (11): attachUser(), protect(), protectAdmin, requireAdmin(), tokenService, requireUserId(), usersController, usersRouter (+3 more)

### Community 182 - "date.utils.ts"
Cohesion: 0.36
Nodes (6): dateFormatter, DateInput, formatShowDate(), getRelativeDateLabel(), getTodayDateString(), timeFormatter

### Community 183 - "RecommendationEventRepositoryPort"
Cohesion: 0.48
Nodes (3): RecommendationEventRepositoryPort, RecordRecommendationInput, RecommendationExposureService

### Community 184 - "shows.routes.ts"
Cohesion: 0.39
Nodes (6): showsController, showsRouter, addShowSchemas, getShowSchemas, showDate, showTime

### Community 185 - "seat.utils.ts"
Cohesion: 0.13
Nodes (18): CHAT_CONFIG, allContiguousGroups(), GENRE_ALIASES, genreKey(), groupPosition(), hourFormatter, localHour(), offCentre() (+10 more)

### Community 186 - "preference.routes.ts"
Cohesion: 0.24
Nodes (9): adminController, adminRouter, adminService, preferenceController, requireUserId(), learningSettingsSchemas, removePreferenceSchemas, setPreferenceSchemas (+1 more)

### Community 187 - "idempotency.test.ts"
Cohesion: 0.05
Nodes (32): bookingsToActivate(), event(), START, LearningPrivacyService, LearningSettings, ActivationContext, ConfidenceBand, decayFactor() (+24 more)

### Community 188 - "preference-http.test.ts"
Cohesion: 0.11
Nodes (24): app, closeMcpSessions(), createApp(), createMcpServer(), errorMessage(), McpSession, sessions, closeDb() (+16 more)

### Community 190 - "shows.repository.ts"
Cohesion: 0.21
Nodes (12): db, DbExecutor, Genre, Movie, movieColumns, MovieRow, toMovie(), Show (+4 more)

### Community 191 - "memory.repository.ts"
Cohesion: 0.09
Nodes (25): embeddingParam(), MEMORY_COLUMNS, MemoryRow, toMemory(), toScoredMemory(), CreateMemoryInput, createMemorySchema, DATA_SOURCES (+17 more)

### Community 192 - "evidence-classifier.ts"
Cohesion: 0.16
Nodes (16): BookingEvidence, BookingEvidenceInput, canonicalGenre(), classifyBooking(), GENRE_ALIASES, Position, RecommendationResolution, ROW_POSITION (+8 more)

### Community 193 - "booking-session.repository.ts"
Cohesion: 0.12
Nodes (21): bookingSessionRepository, RETURNING, SELECT_FROM_CTE, SessionRow, showRef(), TERMINAL_SQL, toSession(), asId() (+13 more)

### Community 194 - "preference-tool-args.ts"
Cohesion: 0.24
Nodes (7): SYSTEM_INPUTS, withToolPreferences(), ResolvedPreference, nonEmpty(), ToolPreferenceArgs, toToolPreferenceArgs(), values()

### Community 195 - "context.serializer.ts"
Cohesion: 0.24
Nodes (10): CONTEXT_LIMITS, ContextSerializer, describe(), resolveContextPreferences(), TIER_LABEL, AgentContext, findMentions(), parsePreferenceAnswer() (+2 more)

### Community 198 - "api-error.ts"
Cohesion: 0.19
Nodes (9): parseClientOrigins(), booleanString, Env, envSchema, parsed, processEvent(), readBookingId(), stripeWebhookHandler (+1 more)

### Community 202 - "BookingSlots"
Cohesion: 0.40
Nodes (3): TemporaryPreferenceInput, BookingSlots, SessionMemoryPort

## Knowledge Gaps
- **671 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+666 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **72 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `show()` connect `Client App Shell` to `seat.utils.ts`, `Booking Assistant UI`, `idempotency.test.ts`?**
  _High betweenness centrality (0.207) - this node is a cross-community bridge._
- **Why does `rankShowsByTime()` connect `seat.utils.ts` to `Client App Shell`, `Admin API & Axios`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Why does `DashBoard()` connect `Client App Shell` to `AddShow.jsx`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _678 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Client App Shell` be split into smaller, more focused modules?**
  _Cohesion score 0.061488673139158574 - nodes in this community are weakly interconnected._
- **Should `Server Errors & Agent Events` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._
- **Should `Booking Assistant UI` be split into smaller, more focused modules?**
  _Cohesion score 0.052614052614052616 - nodes in this community are weakly interconnected._