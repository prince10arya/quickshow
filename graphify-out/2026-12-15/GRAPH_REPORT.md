# Graph Report - .  (2026-12-15)

## Corpus Check
- 231 files · ~209,281 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 857 nodes · 1696 edges · 48 communities (32 shown, 16 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 48 edges (avg confidence: 0.73)
- Token cost: 0 input · 0 output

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

## God Nodes (most connected - your core abstractions)
1. `useAppContext()` - 41 edges
2. `Show` - 20 edges
3. `getMcpChatTools()` - 19 edges
4. `AppProvider()` - 16 edges
5. `useChatStream()` - 13 edges
6. `dateFormat()` - 13 edges
7. `timeFormat()` - 13 edges
8. `Booking` - 13 edges
9. `SeatHoldStore` - 13 edges
10. `User` - 12 edges

## Surprising Connections (you probably didn't know these)
- `QuickShow Architecture Diagram` --semantically_similar_to--> `Current State Architectural Audit`  [INFERRED] [semantically similar]
  quickshow-architecture.html → docs/architecture/current-state.md
- `buildVerifiedSummary()` --references--> `Show`  [EXTRACTED]
  mcp-tools-service/tools/bookingSummary.tool.js → server/models/show.model.js
- `Interactive Architecture Diagram (docs)` --semantically_similar_to--> `Current State Architectural Audit`  [INFERRED] [semantically similar]
  docs/architecture.html → docs/architecture/current-state.md
- `docker-compose.yml (client dev container)` --conceptually_related_to--> `Client README (React + Vite template)`  [INFERRED]
  docker-compose.yml → client/README.md
- `LLM memory is context, MongoDB state is truth` --semantically_similar_to--> `Domain Separation Invariant`  [INFERRED] [semantically similar]
  docs/architecture/agent-memory-architecture.md → docs/architecture/agent-architecture.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Seat hold concurrency defense** — docs_architecture_concurrency_strategy_redis_lua_hold, docs_architecture_concurrency_strategy_durable_db_lock, docs_architecture_concurrency_strategy_memory_seat_hold_store, docs_architecture_current_state_seat_state_machine [INFERRED 0.85]
- **Agent memory context pipeline** — docs_architecture_agent_memory_architecture_seven_collections, docs_architecture_agent_memory_architecture_context_builder, docs_architecture_agent_memory_architecture_context_serializer [EXTRACTED 1.00]
- **Two-tier seat hold protection (Redis + durable DB)** — docs_architecture_seat_state_machine_redis_atomic_hold, docs_architecture_seat_state_machine_db_durable_invariant, docs_architecture_decisions_adr_003_redis_seat_holds, docs_architecture_decisions_adr_002_postgresql_source_of_truth [EXTRACTED 1.00]
- **Idempotent payment webhook processing** — docs_architecture_payment_failure_handling_stripe_webhook, docs_architecture_payment_failure_handling_idempotency_ledger, docs_architecture_decisions_adr_004_idempotent_booking, docs_architecture_payment_failure_handling_reconciliation_cron [INFERRED 0.85]
- **Seat lifecycle state machine** — docs_architecture_seat_state_machine_available, docs_architecture_seat_state_machine_held, docs_architecture_seat_state_machine_booked [EXTRACTED 1.00]

## Communities (48 total, 16 thin omitted)

### Community 0 - "Client App Shell"
Cohesion: 0.07
Nodes (49): App(), assets, dummyBookingData, dummyCastsData, dummyDashboardData, dummyDateTimeData, dummyShowsData, dummyTrailers (+41 more)

### Community 1 - "Server Errors & Agent Events"
Cohesion: 0.06
Nodes (49): ServiceUnavailableError, AGENT_EVENT_STATUS, AGENT_EVENT_TYPE, AgentEvent, agentEventSchema, AiUsage, aiUsageSchema, AgentEventRepository (+41 more)

### Community 2 - "Admin API & Axios"
Cohesion: 0.06
Nodes (48): axios, options, getAllBookings(), getAllShows(), getDashboardData(), COOKIE_OPTS, getMe(), login() (+40 more)

### Community 3 - "Booking Assistant UI"
Cohesion: 0.09
Nodes (32): selectActivities(), selectAgentStatus(), selectCurrentActivity(), selectThinkingSteps(), getStepIndex(), selectCompletedSteps(), selectCurrentBookingStep(), STEP_METADATA (+24 more)

### Community 4 - "ADRs & Rationale"
Cohesion: 0.05
Nodes (49): ADR-001: Modular Monolith Architecture, Rationale: avoid microservices overhead, avoid tangled monolith, ADR-002: Durable Database as Source of Truth, Rationale: Redis is ephemeral and can lose data; bookings need durable audit, ADR-003: Redis Atomic Seat Holds with TTL, Rationale: absorb contention spikes without DB row locks, ADR-004: End-to-End Idempotency, Rationale: retries from clients and Stripe would cause duplicate bookings/charges (+41 more)

### Community 5 - "App Context & Auth"
Cohesion: 0.09
Nodes (33): AppContext, AppProvider(), api, authLogin(), authLogout(), authMe(), authRefresh(), authRegister() (+25 more)

### Community 6 - "Server Config & Chat"
Cohesion: 0.10
Nodes (27): CHAT_CONFIG, connectDb(), app, createMcpServer(), transports, movieSchema, showSchema, bookingSummaryDefinition (+19 more)

### Community 7 - "Chat Controller"
Cohesion: 0.09
Nodes (20): cleanHistory(), getChatConversation(), newChatConversation(), respondWithChatError(), sendChatMessage(), streamChatMessage(), ChatConversation, chatConversationSchema (+12 more)

### Community 8 - "Server Dependencies"
Cohesion: 0.05
Nodes (36): author, dependencies, bcryptjs, @clerk/express, cloudinary, cookie-parser, cors, dotenv (+28 more)

### Community 9 - "Client Dependencies"
Cohesion: 0.06
Nodes (35): dependencies, framer-motion, keen-slider, lucide-react, react, react-dom, react-hot-toast, react-markdown (+27 more)

### Community 10 - "Agent Architecture Docs"
Cohesion: 0.07
Nodes (36): AI Agent & Tool Execution Architecture, BookingContext / BookingFlowStatus, Domain Separation Invariant, Mutating Tools (hold_seats, confirm_booking, cancel_booking), Read-Only Tools, Production-Grade Agent Memory Architecture, BookingSession State Machine, ContextBuilder & Intent-Aware Retrieval (+28 more)

### Community 11 - "Chat Message Rendering"
Cohesion: 0.10
Nodes (17): ChatMessageList(), ChatMessageMarkdown, MarkdownComponents, QuickPrompts(), SUGGESTIONS, BookingTicketWidget(), formatShowDateTime(), GenreChipsWidget() (+9 more)

### Community 12 - "Stripe Webhooks & DB"
Cohesion: 0.11
Nodes (10): connectDb(), stripeWebHooks(), app, shutdown(), reservationRouter, idempotencyMiddleware(), IdempotencyService, authRouter (+2 more)

### Community 13 - "App Error Classes"
Cohesion: 0.15
Nodes (8): AppError, BadRequestError, ForbiddenError, NotFoundError, TooManyRequestsError, UnauthorizedError, globalErrorHandler(), notFoundHandler()

### Community 14 - "Domain Event Bus"
Cohesion: 0.16
Nodes (3): DomainEvent, globalEventBus, SeatHoldStore

### Community 15 - "MCP Service Deps"
Cohesion: 0.12
Nodes (16): dependencies, cors, dotenv, express, @modelcontextprotocol/sdk, mongoose, zod, description (+8 more)

### Community 16 - "Booking Session Service"
Cohesion: 0.28
Nodes (7): BOOKING_SESSION_STATUS, bookingSessionSchema, BookingSessionService, ALLOWED_STATUS_TRANSITIONS, applyCascadeInvalidations(), assertSessionTransition(), isValidSessionTransition()

### Community 17 - "Memory Model & Vectors"
Cohesion: 0.25
Nodes (5): Memory, MEMORY_TYPE, memorySchema, MongoMemoryVectorStore, MemoryRepository

### Community 18 - "Show & Conflict"
Cohesion: 0.30
Nodes (4): ConflictError, Show, showSchema, InventoryService

### Community 19 - "Booking Service"
Cohesion: 0.26
Nodes (5): createDomainEvent(), BookingService, Reservation, reservationSchema, ReservationService

### Community 20 - "State Machines"
Cohesion: 0.33
Nodes (8): assertBookingTransition(), BOOKING_STATES, isValidBookingTransition(), VALID_BOOKING_TRANSITIONS, assertSeatTransition(), isValidSeatTransition(), SEAT_STATES, VALID_TRANSITIONS

### Community 21 - "Booking Controller"
Cohesion: 0.36
Nodes (5): confirmDummyPayment(), createBooking(), getOccupiedSeats(), validateCreateBooking, validateGetSeats

### Community 22 - "User Preferences"
Cohesion: 0.36
Nodes (3): UserPreference, userPreferenceSchema, UserPreferenceRepository

### Community 33 - "Vercel Config A"
Cohesion: 0.50
Nodes (3): builds, routes, version

### Community 37 - "Vercel Config B"
Cohesion: 0.50
Nodes (3): builds, routes, version

## Knowledge Gaps
- **174 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+169 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Show` connect `Show & Conflict` to `Admin API & Axios`, `Booking Service`, `Server Config & Chat`?**
  _High betweenness centrality (0.094) - this node is a cross-community bridge._
- **Why does `buildVerifiedSummary()` connect `Server Config & Chat` to `Show & Conflict`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Why does `dependencies` connect `Server Dependencies` to `Admin API & Axios`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _180 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Client App Shell` be split into smaller, more focused modules?**
  _Cohesion score 0.07004103967168263 - nodes in this community are weakly interconnected._
- **Should `Server Errors & Agent Events` be split into smaller, more focused modules?**
  _Cohesion score 0.05709876543209876 - nodes in this community are weakly interconnected._
- **Should `Admin API & Axios` be split into smaller, more focused modules?**
  _Cohesion score 0.061018437225636525 - nodes in this community are weakly interconnected._