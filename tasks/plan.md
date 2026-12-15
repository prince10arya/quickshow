# Implementation Plan: MongoDB → PostgreSQL (Drizzle)

## Overview
Move all persistence from Mongoose to PostgreSQL via Drizzle ORM. Schema: `docs/architecture/pg-schema-design.md`.
**Gate: Phase 0 (schema approval) must be approved by the user before any code or dependency change.**

## Architecture decisions
- Repository layer is the only place that touches the DB. Services keep calling repositories, so the swap is local.
- MCP tools (`mcp-tools-service`) must not import DB models in `server/services/chat/tools`; they keep their own DB access inside the MCP service (rule: `.claude/rules/mcp-tool-architecture.md`). They need the same schema, so share it as a package or duplicate the minimal read models (decide in Phase 1).
- Outputs keep widget keys `movies`, `shows`, `bookingSummary`.
- Raw SQL via `db.execute<Row>(sql\`\`)`, typed rows, parameterized.
- Greenfield: no data migration (no real Mongo users). Dev data via seed script.
- Cut over per domain, behind a `DB_BACKEND=mongo|pg` flag per repository, so rollback is a flag flip.
- TDD: each repository gets a contract test run against both the Mongo fake and Postgres (test DB), RED first.

## Phases
- Phase 0: schema review (this gate).
- Phase 1: Drizzle setup + schema files + generated migration (not applied to shared DB).
- Phase 2: Catalog + seats + booking (highest risk: concurrency) vertical slice.
- Phase 3: Chat, memory, preferences, budget.
- Phase 4: Seed script, remove Mongoose.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Seat double-booking during cutover | High | PK `(show_id, seat_id)`; existing `concurrency.test.js` ported first |
| pgvector recall with `user_id` filter | Med | Measure; iterative scan or per-user seq scan |
| Serverless (Vercel) connection exhaustion | Med | Pooled connection string, small pool size |
| MCP service and server drift on schema | Med | Single shared schema package |

## Open questions
See section 7 of the schema design doc (Q1–Q6).
