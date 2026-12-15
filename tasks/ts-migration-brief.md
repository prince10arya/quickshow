# TypeScript + Postgres migration: shared brief (read first)

Goal: move `server/` from JavaScript + Mongoose to TypeScript + Drizzle/Postgres, inside `server/src/`.
The Postgres schema is final (`server/src/db/schema/*.ts`, migration `server/drizzle/migrations/0000_*.sql`). Do not change it
unless you find a real bug; if you must, STOP and report it instead (the lead owns the schema).
The old JS code stays in place while you work (`server/controllers`, `server/modules`, `server/services`, `server/models`, ...).
READ it for behaviour, port it faithfully into `server/src/`, and do NOT delete or edit it. The lead deletes it at cutover.
Some old files have uncommitted user edits (`services/chat/agent/streamHandler.js`, `services/chat/prompts/systemPrompt.js`,
`mcp-tools-service/tools/bookingSummary.tool.js`, `mcp-tools-service/tools/suggestSeats.tool.js`). Port the CURRENT content.

## Hard rules
- Follow `.claude/rules/backend-code-structure.md` (layers: routes -> controller -> service -> repository; services never import
  express types; controllers never touch the DB; Zod validation at the route; services/repositories throw `ApiError`).
- Follow `.claude/rules/mcp-tool-architecture.md` (chat tools in the server never touch the DB; tools live in `mcp-tools-service`).
- Do NOT commit. Do NOT run `db:migrate`/`db:generate`. NEVER connect to the real database in `server/.env` (it is a shared Neon DB).
  All DB-touching tests use the in-memory PGlite helper below. Do not print or copy secrets from any `.env`.
- Do not edit anything under `client/`. Do not touch files outside your assigned area, except to add a missing dependency to
  `server/package.json` via `npm i` (tell the lead).
- Strict TypeScript. No `any` (use `unknown` + narrowing, generics, discriminated unions, `as const` unions, `z.infer`). Use `satisfies`
  and mapped/utility types where they make the code safer; do not over-engineer types.

## Conventions
- ESM, TS `module: NodeNext`: relative imports MUST end in `.js` (`import { x } from './x.js'` resolves to `x.ts`).
- File names kebab-case: `booking-session.service.ts`. Folders under `server/src/modules/<feature>/` with
  `<feature>.routes.ts | .controller.ts | .service.ts | .repository.ts | .schema.ts | .types.ts` as needed (extra files fine).
- Routers: `export const <feature>Router = Router()` (named export). Mount paths are fixed by `src/app.ts` (see below). Keep the existing URL paths and
  HTTP response JSON shapes exactly, because the React client depends on them (grep `client/src` for the fields it reads).
  Mongo `_id` fields stay named `_id` in responses (value is now a UUID string). `Booking.isPaid` stays in responses as
  `status === 'CONFIRMED'`. Populated relations keep their nested shape. Mongo typos stay in the API (`occupiedSeats`, `original_laguage`
  only if the client reads them) but are mapped in the repository, never leaked into the DB layer.
- Repositories use RAW SQL: ``db.execute<Row>(sql`...`)`` from `drizzle-orm` with typed rows, `${param}` for every value (never concatenate).
  `db`/`DbExecutor` come from `src/config/db.ts`. Accept `executor: DbExecutor = db` so callers can pass a transaction
  (`db.transaction(async (tx) => ...)`). Alias columns to camelCase in SQL (`user_id AS "userId"`). No `SELECT *`. Use `RETURNING`.
  Cast aggregates (`COUNT(*)::int`). Cast uuid params (`${id}::uuid`). Map rows to domain types in the repository.
- Drizzle's pg driver returns timestamptz/date as STRINGS ("2026-12-15 10:10:55.184+00") and numeric as STRING. Use `src/utils/pg-values.ts`
  (`toDate`, `toIso`, `toNumber`, `toVectorLiteral`). JS `Date` params are fine. Verify how drizzle renders array params
  (`ANY(${ids}::uuid[])`) against the test DB before relying on it. Mongo-era ids are gone: ids are uuid (movies.id is TMDB text).
- Errors: `throw new ApiError(status, message, code?)` / `ApiError.notFound(...)` from `src/utils/api-error.ts`. No try/catch in controllers;
  wrap handlers with `asyncHandler` from `src/utils/async-handler.ts`. The global middleware already maps Postgres SQLSTATEs (23505 -> 409, 22P02 -> 400).
- Validation: Zod 4 (`zod`) schemas in `<feature>.schema.ts`, exported as `{ body?, params?, query? }`, used with
  `validate(schemas)` and read with `getValidated<typeof schemas>(req)` (`src/middlewares/validate.middleware.ts`).
- Config: `import { env } from '../../config/env.js'` (validated, typed). Add new env vars to `src/config/env.ts` only if truly missing
  (tell the lead). Logging: `logger` from `src/config/logger.ts`.
- Auth: `protect`, `optionalProtect`, `protectAdmin` from `src/middlewares/auth.middleware.ts`; `req.user` is `{ sub: uuid, role, iat, exp, iss }`.
  User lookups: `usersRepository` in `src/modules/users/users.repository.ts` (read-only for you).

## Foundation already written (lead)
`src/config/{env,db,logger,inngest}.ts`, `src/utils/{api-error,async-handler,pg-values}.ts`, `src/middlewares/{auth,validate,error}.middleware.ts`,
`src/modules/auth/*`, `src/modules/users/{users.types,users.repository}.ts`, `src/types/express.d.ts`, `src/app.ts`, `src/server.ts`, `src/db/schema/*`.

## Mount contract (src/app.ts already imports these exact names/paths; create them)
| URL prefix | import |
|---|---|
| `/api/shows` | `modules/shows/shows.routes.ts` -> `showsRouter` |
| `/api/admin` | `modules/admin/admin.routes.ts` -> `adminRouter` |
| `/api/user` | `modules/users/users.routes.ts` -> `usersRouter` |
| `/api/bookings` | `modules/bookings/bookings.routes.ts` -> `bookingsRouter` |
| `/api/stripe` | `modules/bookings/stripe-webhook.controller.ts` -> `stripeWebhookHandler` (express RequestHandler; mounted with express.raw) |
| `/api/reservations` | `modules/reservations/reservations.routes.ts` -> `reservationsRouter` |
| `/api/chat` | `modules/chat/chat.routes.ts` -> `chatRouter` |
| (shutdown) | `modules/chat/agent/mcp-client.ts` -> `closeMcpClient` |

## Tests
Use `node:test` + `node:assert/strict`, files `server/test/**/*.test.ts`. Repository/service tests run against real Postgres semantics:
```ts
import { startTestDb } from './helpers/test-db.js';       // see server/test/helpers/test-db.ts and smoke.test.ts
const testDb = await startTestDb();                      // BEFORE importing anything that imports config/env or config/db
const { someService } = await import('../src/modules/x/x.service.js');
beforeEach(() => testDb.reset());  after(async () => { await testDb.stop(); (await import('../src/config/db.js')).closeDb(); });
```
Run one file: `cd server && node --import tsx --test test/<file>.test.ts`. Typecheck: `cd server && npx tsc --noEmit` (other agents' files may still
have errors while you work; make sure YOUR files are clean). Port the matching old tests from `server/test/*.test.js` (TDD: tests first for
repositories/services where practical) and keep their intent.

## Final report (keep it short)
Files created, anything you changed in behaviour or response shape (and why), deviations from this brief, open problems, test + tsc status for your area.
