# Authentication: JWT bearer token

Date: 2026-12-16
Status: implemented (migration `0002_breezy_maginty.sql` drops the unused `sessions` table)
Replaces: server-side sessions in the `qs_session` cookie (2026-12-15)

## Decision

Login returns one signed JWT. The client keeps it in `localStorage` and sends `Authorization: Bearer <token>` on every request. There is no refresh token, no cookie, no `sessions` table and no logout endpoint.

## How it works

| Step | Behavior |
|---|---|
| Register / login | Server checks the password with bcrypt and answers `{ success, user, token }`. The client stores `token`. |
| Every request | `protect` reads the `Authorization` header, verifies the signature and expiry, and sets `req.user = { sub, role }`. A missing, malformed, forged or expired token means `401`. |
| Page reload | The client calls `GET /api/auth/me` with the stored token. `200` restores the user. `401` clears the token. |
| Logout | The client deletes the token. Nothing happens on the server. |
| Expiry | 7 days from login, fixed. After that the user signs in again. |

## Token

`server/src/modules/auth/token.service.ts`

- Algorithm HS256, pinned on verify, so `alg: none` and algorithm swaps are rejected.
- Claims: `sub` (user id), `role`, `iat`, `exp`.
- `JWT_SECRET` signs it. In production it is required and must be at least 32 characters, or the server refuses to start. Development and test use a fixed dev secret.
- `verify` returns `null` for anything invalid (bad signature, expired, unknown role, no `sub`). Callers never see a `jsonwebtoken` error.

## Route guards

`server/src/middlewares/auth.middleware.ts`

- `protect`: token required, otherwise `401 UNAUTHORIZED`.
- `optionalProtect`: attaches the user when the token is valid and treats everything else as a guest. Used by `/api/chat/*`, so a stale token in `localStorage` never breaks guest chat.
- `protectAdmin`: `protect` plus `role === 'admin'`.

Only the `Bearer` scheme is accepted. Cookies are ignored.

## Trade-offs to know about

- **No server-side revocation.** A stolen token works until it expires. Rotating `JWT_SECRET` logs everyone out.
- **Role is read from the token.** A promotion or demotion applies on the next login, up to 7 days later. `/api/auth/me` reads the user from the database, so a deleted user gets `404` there, but other routes still trust the token.
- **`localStorage` is readable by any script on the page.** An XSS bug exposes the token. There is no CSRF risk, because the browser does not attach the token on its own.
- No rate limiting on login yet.

## CORS

`CLIENT_URL` (comma-separated) still feeds CORS. `credentials` is off because no cookies are used. The origin guard middleware is gone.

## Files

- Server: `modules/auth/{token.service,auth.service,auth.controller,auth.routes,auth.types}.ts`, `middlewares/auth.middleware.ts`, `config/env.ts`.
- Client: `services/token.js` (storage and header), `services/auth.service.js`, `store/slices/authSlice.js`, `context/AppContext.jsx` (axios interceptor), `useChatStream.js` (SSE `fetch` header).
- Tests: `server/test/{auth,auth-http,cors-http}.test.ts`.
