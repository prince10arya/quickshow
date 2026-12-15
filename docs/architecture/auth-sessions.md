# Authentication: server-side sessions

Date: 2026-12-15
Status: implemented (migration `0001_blue_randall.sql` generated, not applied)
Replaces: JWT access token + JWT refresh-token cookie

## Decision

Login state is a row in the `sessions` table. The browser holds one opaque random token in an httpOnly cookie named `qs_session`. There is no JWT, no access token in client memory, and no refresh endpoint.

### Why

- **Revocation is real.** Deleting the row ends the session immediately. With the old design a stolen refresh token stayed valid for 7 days because nothing was stored on the server.
- **Less client code.** The client never sees a token. `withCredentials` sends the cookie, and every `Authorization: Bearer ...` header and the `getToken()` helper are gone.
- **Role changes apply at once.** The role is read from `users` on every request, so promoting or demoting a user takes effect on the next call. A JWT carried the role for up to 15 minutes.
- **Fits the shape of the app.** One Express API and one React client. JWTs mainly pay off when many services must verify tokens without a shared database.

### Costs

- One indexed lookup (`sessions` joined to `users`) per authenticated request.
- Cookie authentication needs CSRF protection (see below).
- Cross-domain deployment needs `SameSite=None; Secure` over HTTPS.

## How it works

| Step | Behavior |
|---|---|
| Register / login | Server creates a session, stores `sha256(token)`, and sets the cookie. The body contains only `{ success, user }`. Any session the browser still held is ended first, so a cookie is never reused across logins (no session fixation). |
| Every request | `protect` reads the cookie, hashes it, and loads the session joined with the user. No row or an expired row means `401`. |
| Page reload | The client calls `GET /api/auth/me`. The browser attaches the cookie. `200` restores the user, `401` means logged out. |
| Logout | The session row is deleted and the cookie is cleared. A copied cookie stops working. |
| Expiry | Sliding 7 days from last use, capped at 30 days from login. Expiry is rewritten at most once per hour, and the cookie is re-sent with the new `maxAge` when that happens. |
| Cleanup | Hourly Inngest job `purge-expired-login-sessions`. |

Only the SHA-256 hash of the token is stored. The token is 32 random bytes, so a fast hash without a salt is enough, and a leaked table cannot be replayed as cookies.

## Cookie attributes

`server/src/modules/auth/auth-cookie.ts`:

| Environment | Attributes |
|---|---|
| production | `HttpOnly; Secure; SameSite=None; Path=/` (client and API on different sites) |
| development, test | `HttpOnly; SameSite=Lax; Path=/` (localhost ports are same-site) |

`SameSite=None` without `Secure` is never used. Chrome and Edge reject it, which caused the logged-out-on-refresh bug (see `docs/debugging/2026-12-15-logged-out-on-refresh.md`).

## CSRF

The browser sends the cookie automatically, so state-changing requests must be proven to come from the app. `server/src/middlewares/origin-guard.middleware.ts` runs on all browser-facing routers:

- `GET`, `HEAD`, `OPTIONS` pass.
- Other methods must carry an `Origin` (or `Referer`) that matches a configured client origin, otherwise `403 CROSS_ORIGIN_BLOCKED`.
- `CLIENT_URL` accepts several comma-separated URLs. Each is reduced to its origin, so a trailing slash or path is harmless. The same list feeds CORS.
- A request with neither header is not from a browser page and passes.
- The Stripe webhook (`/api/stripe`) and Inngest (`/api/inngest`) are server-to-server and are not guarded.
- `CLIENT_URL` is required when `NODE_ENV=production`, so the guard cannot be silently off in production.

## Schema

`sessions`: `id`, `user_id` (FK to `users`, `ON DELETE CASCADE`), `token_hash` (unique), `user_agent`, `ip`, `created_at`, `last_seen_at`, `expires_at`. Indexes on `user_id` and `expires_at`.

## Deployment: keep the cookie first-party

The client and the API are separate Vercel projects on `*.vercel.app`. `vercel.app` is on the Public Suffix List, so two `*.vercel.app` domains are different sites, and a cookie set by the API is a third-party cookie. Safari, Firefox and Chrome with third-party cookies blocked drop it, and every page reload logs the user out (`/api/auth/me` returns 401).

So the browser never talks to the API domain directly. `client/vercel.json` rewrites `/api/:path*` on the client domain to the API project, the client is built with an empty `VITE_BASE_URL`, and the cookie is first-party. The Stripe webhook still points at the API domain directly. Custom domains on one parent domain (`app.example.com`, `api.example.com`) would also work without the rewrite.

## Behavior notes

- Optional-auth routes (`/api/chat/*`) treat a stale or unknown cookie as a guest. Browsers resend expired cookies, so answering `401` there would break guest chat.
- `sessionsService.destroyAllForUser(userId)` exists for "log out everywhere" and password change. No route uses it yet.
- No rate limiting on login yet.

## Files

- Server: `modules/auth/{sessions.repository,sessions.service,session.constants,auth-cookie,auth.service,auth.controller,auth.routes}.ts`, `middlewares/{auth,origin-guard}.middleware.ts`, `db/schema/users.schema.ts`.
- Client: `services/auth.service.js`, `store/slices/authSlice.js` (`bootstrapAuth` now calls `/me`), `useChatStream.js` (SSE `fetch` uses `credentials: 'include'`).
- Tests: `server/test/{sessions,auth,auth-http,origin-guard,auth-cookie}.test.ts`.
