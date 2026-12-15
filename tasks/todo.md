# Task list: MongoDB → PostgreSQL

## Phase 0: Gate
- [ ] **T0 Schema approval.** Answer Q1–Q6 in `docs/architecture/pg-schema-design.md`, approve or amend schema.

## Phase 1: Foundation (blocked by T0)
- [ ] T1 Add `drizzle-orm`, `drizzle-kit`, `pg`; `drizzle.config.ts`; `db.js` pool. Verify: `drizzle-kit check` passes. (S)
- [ ] T2 Write schema files (`server/drizzle/schemas/*.schema.ts`, `index.ts`). Verify: type-check. (M)
- [ ] T3 Generate migration, read the SQL (no drop+add renames, no NOT NULL without default). Do NOT apply to shared DB. (S)
- [ ] T4 Test DB harness (docker-compose Postgres + pgvector), `npm test` runs migrations. (S)
### Checkpoint: schema applies cleanly to an empty local DB

## Phase 2: Catalog, seats, booking
- [ ] T5 RED: contract tests for movie/show repositories; GREEN: pg repos. (M)
- [ ] T6 RED: port `concurrency.test.js` (parallel confirm on same seat, exactly one wins); GREEN: `show_seats` insert. (M)
- [ ] T7 Booking + reservation repos incl. sweeper for expired HELD (partial index). (M)
- [ ] T8 MCP tools read from pg; widget payload keys unchanged. (M)
### Checkpoint: booking flow works end to end on pg, existing tests pass

## Phase 3: Chat and memory
- [ ] T9 conversations, messages, summaries, agent_events repos. (M)
- [ ] T10 booking_sessions repo (optimistic `version`) + expiry sweeper via Inngest. (M)
- [ ] T11 memories + pgvector search, preferences upsert, `ai_usage` atomic upsert. (M)
### Checkpoint: agent chat flow passes `modular.chat.test.js`, `agentMemory.test.js`

## Phase 4: Seed and cleanup
- [ ] T12 Seed script: movies, genres, shows (replaces any Mongo dev data). (S)
- [ ] T13 `EXPLAIN (ANALYZE, BUFFERS)` on hot queries with seeded data. (S)
- [ ] T14 Flip flag, remove Mongoose and Mongo env vars. (S)

---

## Status update: backend cutover done (greenfield, no DB_BACKEND flag)

- `server/` is now TypeScript under `server/src/` (layered feature modules, Zod validation, `ApiError`, Drizzle schema in `src/db/schema`).
- All repositories use raw SQL (`db.execute(sql...)`). Mongoose and express-validator are removed from `server/` and `mcp-tools-service/`.
- `mcp-tools-service/` is TypeScript on Postgres, independent of server code.
- Verified: `tsc --noEmit` clean in both packages; server 274 tests and mcp-tools-service 33 tests pass on in-memory Postgres (PGlite + pgvector) using the real migration.
- NOT done: migration `0000` is not applied to the real database (run `npm run db:migrate` in `server/`); no seed script yet; embeddings are still never produced (pgvector search works but `memories.embedding` stays NULL).
