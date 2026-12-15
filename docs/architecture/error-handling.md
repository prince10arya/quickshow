# Error handling

Date: 2026-12-15

## Goal

Every failure reaches the client with a status and a code that say **what** went wrong, and a 500 means only one thing: a bug on our side. Internal details (SQL, parameters, provider messages, hostnames) go to the log, never to the client.

## Response shape

```json
{
  "success": false,
  "code": "SEAT_ALREADY_BOOKED",
  "message": "Seat A1 is already booked.",
  "errors": [{ "field": "seatIds", "message": "..." }],
  "requestId": "6f1c2e0a-..."
}
```

- `errors` appears only for validation failures.
- `requestId` is also sent as the `X-Request-Id` response header. A user can quote it, and it matches the server log line.
- Retryable failures (503, 504, some 409s) send `Retry-After`.

## Throwing errors

Use the code catalog in `server/src/utils/error-codes.ts`. The code fixes the status and a default, user-safe message:

```ts
throw ApiError.of('SHOW_NOT_FOUND');
throw ApiError.of('SEAT_ALREADY_BOOKED', { message: `Seat ${seatId} is already booked.` });
throw ApiError.of('AGENT_TOOLS_UNAVAILABLE', { cause: error, retryAfterSeconds: 10 });
```

- Add a new code to the catalog instead of reusing a generic one when the client could react differently.
- A custom `message` must be safe to show to a user. Put internals in `cause`, which is logged.
- `ApiError.badRequest()`, `notFound()` and the other factories still work and accept a code of the matching status, checked at compile time (`CodeWithStatus<404>`).

## What the global handler does with everything else

`server/src/utils/error-classifier.ts` turns anything thrown into an `ApiError`:

| Source | Example | Result |
|---|---|---|
| `ApiError`, also when wrapped as a `cause` | `ApiError.of('EMAIL_TAKEN')` | unchanged |
| Express / body-parser | malformed JSON, body too large | 400 `MALFORMED_JSON`, 413 `PAYLOAD_TOO_LARGE`, 415 |
| Postgres rule broken | 23505, 23503, 22P02, 22001, 23514 | 409 `DUPLICATE_KEY` (or `EMAIL_TAKEN` / `SEAT_ALREADY_BOOKED` for known constraints), 409, 400 ... |
| Postgres contention | 40001, 40P01, 55P03 | 409 `CONCURRENT_UPDATE` |
| Postgres down or slow | 08xxx, 53xxx, 57P01, pool timeouts, 57014 | 503 `DATABASE_UNAVAILABLE` / `DATABASE_TIMEOUT` + `Retry-After` |
| Network | `ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND` anywhere in the cause chain | 503 `SERVICE_UNAVAILABLE` |
| Stripe | card declined / rate limit / connection / other | 402 `PAYMENT_DECLINED` / 503 / 503 / 502 |
| Other SDKs with an HTTP status (LLM provider...) | provider 401, 429, 504 | 502 `UPSTREAM_ERROR`, 503 `UPSTREAM_RATE_LIMITED`, 504 `UPSTREAM_TIMEOUT` |
| Anything else | `TypeError`, SQL syntax error | 500 `INTERNAL_ERROR`, generic message, full log |

Another service's 401 or 404 is never passed through as ours: a provider's "invalid API key" would otherwise log the user out in the client.

## Logging

- 4xx: not logged (expected client mistakes).
- Operational 5xx (a dependency failed): one warning with the code, request id, route, user id and the cause chain.
- Non-operational (a bug): an error with the full stack and cause chain.
- Streaming responses that already sent headers are closed instead of receiving JSON.

## Chat

`modules/chat/chat.errors.ts` keeps the assistant's own labels (`BUDGET_EXCEEDED` 429, `ASSISTANT_UNAVAILABLE` 503). Dependency outages keep their code. A database rule broken inside a chat turn is our bug (500). Any other agent failure is 502 `ASSISTANT_UPSTREAM_ERROR` with a generic message; the provider's raw text is only logged.

## Process level

- `uncaughtException`: log, close the server, the database and the MCP client, exit 1 (pm2 restarts). Hard exit after 10 seconds.
- `unhandledRejection`: logged, the process keeps running.
- Database unreachable at startup: a clear log line and exit 1.

## Tests

`server/test/error-classifier.test.ts` (mapping table), `server/test/error-http.test.ts` (real middleware chain over HTTP).
