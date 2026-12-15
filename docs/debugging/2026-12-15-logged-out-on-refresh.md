# Bug report: user is logged out when the page is refreshed

Date: 2026-12-15
Status: fixed (not yet committed). Superseded the same day: the login design moved from JWT access/refresh tokens to server-side sessions, see `docs/architecture/auth-sessions.md`. The cookie-attribute lesson below still applies to the new `qs_session` cookie.
Area: server auth module, cookie handling

## 1. Summary

Refreshing the browser tab logged the user out. The cause was the attributes of the httpOnly `refreshToken` cookie. In development the server set it as `SameSite=None` **without** `Secure`. Chrome and Edge reject that combination, so the cookie was never stored, and the silent re-login after a refresh had nothing to send and got `401`.

The fix sets `SameSite=Lax` outside production, keeps `SameSite=None; Secure` in production, and makes logout clear the cookie with the same attributes.

## 2. How the login is supposed to survive a refresh

The design has two tokens:

| Token | Where it lives | Lifetime |
|---|---|---|
| Access token (JWT) | JavaScript memory only (`client/src/services/auth.service.js`) | 15 minutes |
| Refresh token (JWT) | httpOnly cookie `refreshToken`, set by the server | 7 days |

Memory is wiped on every page load. So on load the client runs `bootstrapAuth` (`client/src/store/slices/authSlice.js`):

1. `POST /api/auth/refresh`. The browser attaches the `refreshToken` cookie.
2. The server returns a new access token.
3. `GET /api/auth/me` loads the user.

If step 1 fails, `bootstrapAuth.rejected` sets `user = null`. The user looks logged out. So "logged out on refresh" means step 1 fails. The question is why.

## 3. Investigation steps

### Step 1: Reproduce and localize the layer

The symptom only appears on a reload, which points at the cookie and the `/refresh` call, not at login itself (login worked). I read the three pieces involved:

- Client: `authSlice.js` (`bootstrapAuth`), `AppContext.jsx` (calls it on mount; `withCredentials = true`).
- Server: `auth.controller.ts` (sets the cookie), `auth.service.ts` (`refresh`).

Reading showed nothing wrong in the logic. The client sends credentials, and the server reads `req.cookies.refreshToken`. That moved suspicion to the cookie itself.

### Step 2: Check whether this is a regression from the Mongo-to-Postgres/TypeScript migration

I compared the cookie options in the old JavaScript controller (`git show 8d9e2dc^:server/controllers/auth.controller.js`) with the new one. They are identical:

```js
httpOnly: true,
secure: process.env.NODE_ENV === 'production',
sameSite: 'none',
```

The migration did not introduce this. It is a pre-existing bug.

### Step 3: Find what `secure` evaluates to at runtime

`secure` depends on `NODE_ENV`. Two places set it:

- `server/.env` has `NODE_ENV=production` (used by `npm run dev`).
- `ecosystem.config.cjs` forces `NODE_ENV: 'development'` for the pm2 apps. `dotenv/config` does not override an already-set variable, so under pm2 the value is `development`.

Under pm2 the cookie is therefore `SameSite=None` with `secure: false`.

### Step 4: Prove the server side is healthy

To rule out the server, I ran the real Express app against an in-memory Postgres (PGlite; the real Neon database was never touched) and called the endpoints over HTTP with a hand-managed cookie jar:

| Request | Result |
|---|---|
| `POST /api/auth/register` | `201`, `Set-Cookie: refreshToken=...; HttpOnly; SameSite=None` (no `Secure` in development) |
| `POST /api/auth/refresh` without cookie | `401 No refresh token` |
| `POST /api/auth/refresh` with the cookie | `200`, new access token |

The server works whenever the cookie arrives. So the failure is in the cookie being stored or sent by the browser, not in the server logic.

### Step 5: Reproduce in a real browser

A manual cookie jar does not apply browser rules, so I built a small harness: the real app on one localhost port, a static page on another localhost port (like Vite `5173` and server `8080`), and headless Chrome. The page registers and then calls `/api/auth/refresh` with `credentials: 'include'`.

| `NODE_ENV` | register | refresh |
|---|---|---|
| `development` (pm2) | 201 | **401** (bug reproduced) |
| `production` | 201 | 200 |

This confirms the root cause: with `NODE_ENV=development`, Chrome drops the cookie.

### Step 6: Why Chrome drops it

Browsers treat `SameSite=None` as "send this cookie in cross-site contexts" and require such a cookie to be `Secure`. A `SameSite=None` cookie without `Secure` is rejected outright (Chrome since version 80). The cookie never reaches the cookie jar, so the next request has no `Cookie` header and the server answers `401 No refresh token`.

Why production "worked": with `secure: true`, Chrome accepts the cookie even on `http://localhost`, because it treats localhost as a secure context for this purpose.

## 4. Root cause

`sameSite: 'none'` was hard-coded for every environment, while `secure` was only `true` in production. In any non-production run, the cookie was `SameSite=None` without `Secure`, which Chrome and Edge refuse to store.

Contributing factor: pm2 forces `NODE_ENV=development`, while `server/.env` says `production`. Two ways of starting the server gave two different behaviours, which made the bug look intermittent.

## 5. Fix

New file `server/src/modules/auth/auth-cookie.ts` with two pure functions:

- `refreshCookieOptions(nodeEnv)`
  - production: `httpOnly`, `Secure`, `SameSite=None` (client and API on different sites).
  - otherwise: `httpOnly`, not `Secure`, `SameSite=Lax`. In development the client (`localhost:5173`) and API (`localhost:<PORT>`) are the same site, because the port is not part of a site, so Lax cookies are sent on these requests.
- `refreshCookieClearOptions(nodeEnv)`: the same attributes without `maxAge`, for `res.clearCookie`.

`auth.controller.ts` now uses them. Logout previously cleared the cookie with `SameSite=Strict`, which did not match how it was set. It now matches.

## 6. Verification

| Check | Result |
|---|---|
| Regression test `server/test/auth-cookie.test.ts` before the fix | failed (module did not exist) |
| Same test after the fix | 7/7 pass |
| Real Chrome, `NODE_ENV=development` | refresh `200` (was `401`) |
| Real Chrome, `NODE_ENV=production` | refresh `200` (unchanged) |
| `tsc --noEmit` | clean |
| Full server suite | 281/281 pass (274 before + 7 new) |

The test encodes the invariant that caused the bug: a `SameSite=None` cookie must always be `Secure`.

## 7. What you need to do

- Restart the server so the new code runs. Under pm2 the server watches `src`, so it restarts by itself; otherwise run `npm run restart`.
- **Log in again once.** Cookies set by the old code were never stored, so there is nothing to recover. After the new login, refresh the page: the session should hold.

## 8. Limits and notes

- The test harness used Chrome. Firefox accepted the old cookie, which is why the bug may not appear there.
- Open the client at `http://localhost:5173`. `CLIENT_URL` in `server/.env` is `http://localhost:5173`, and CORS allows only that origin. Opening it at `127.0.0.1` or a LAN address makes requests cross-site, so a `Lax` cookie would not be sent. (CORS would already block those origins.)
- For a real deployment with client and API on different domains, keep `NODE_ENV=production` so the cookie is `SameSite=None; Secure`, and serve both over HTTPS.
- `server/.env` has `NODE_ENV=production` while pm2 overrides it to `development`. Consider setting `NODE_ENV=development` in the local `.env` so both ways of starting the server behave the same.
- Not changed: the refresh token is not revoked server-side on logout. It stays valid until it expires. This is a separate hardening item.
