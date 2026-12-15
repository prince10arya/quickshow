import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

const CLIENT = 'http://client.test';
process.env.CLIENT_URL = CLIENT;
const testDb: TestDb = await startTestDb();
const { createApp } = await import('../src/app.js');

let server: Server;
let base = '';

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
beforeEach(async () => {
  await testDb.reset();
});
after(async () => {
  server.close();
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const json = { 'Content-Type': 'application/json', Origin: CLIENT };
const credentials = { email: 'ada@example.com', password: 'secret1' };

const call = (path: string, init: RequestInit & { cookie?: string } = {}) => {
  const { cookie, headers, ...rest } = init;
  return fetch(`${base}${path}`, {
    ...rest,
    headers: { ...json, ...(cookie ? { Cookie: cookie } : {}), ...(headers as Record<string, string>) },
  });
};

/** `qs_session=<token>` from the Set-Cookie header, as a browser would store and replay it. */
const cookieFrom = (response: Response): string => {
  const header = response.headers.get('set-cookie') ?? '';
  return header.split(';')[0] ?? '';
};

const register = async () => {
  const response = await call('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Ada Lovelace', ...credentials }),
  });
  return { response, cookie: cookieFrom(response) };
};

test('register sets an httpOnly session cookie and returns no token in the body', async () => {
  const { response, cookie } = await register();
  assert.equal(response.status, 201);
  const setCookie = response.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /^qs_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Path=\//i);
  assert.ok(cookie.length > 'qs_session='.length + 30);

  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.success, true);
  assert.ok(body.user);
  assert.equal('accessToken' in body, false);
  assert.equal('refreshToken' in body, false);
});

test('the session survives a "page reload": the cookie alone restores the user via /me', async () => {
  const { cookie } = await register();
  const me = await call('/api/auth/me', { cookie });
  assert.equal(me.status, 200);
  const body = (await me.json()) as { user: { email: string } };
  assert.equal(body.user.email, 'ada@example.com');
});

test('/me without a cookie is 401', async () => {
  const me = await call('/api/auth/me');
  assert.equal(me.status, 401);
});

test('a forged or bearer-only credential does not authenticate', async () => {
  const forged = await call('/api/auth/me', { cookie: 'qs_session=forged-value' });
  assert.equal(forged.status, 401);
  const { cookie } = await register();
  const token = cookie.split('=')[1] ?? '';
  const bearer = await call('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(bearer.status, 401);
});

test('login issues a fresh session and replaces the one the browser still held', async () => {
  const { cookie: oldCookie } = await register();
  const login = await call('/api/auth/login', { method: 'POST', body: JSON.stringify(credentials), cookie: oldCookie });
  assert.equal(login.status, 200);
  const newCookie = cookieFrom(login);
  assert.notEqual(newCookie, oldCookie);

  assert.equal((await call('/api/auth/me', { cookie: newCookie })).status, 200);
  assert.equal((await call('/api/auth/me', { cookie: oldCookie })).status, 401, 'old session was ended');
});

test('wrong password is 401 and sets no cookie', async () => {
  await register();
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ ...credentials, password: 'wrong-password' }),
  });
  assert.equal(login.status, 401);
  assert.equal(login.headers.get('set-cookie'), null);
});

test('logout revokes the session on the server, not just in the browser', async () => {
  const { cookie } = await register();
  const logout = await call('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') ?? '', /qs_session=;/);

  // A copied cookie is dead too. This is the point of server-side sessions.
  assert.equal((await call('/api/auth/me', { cookie })).status, 401);
});

test('the refresh endpoint is gone', async () => {
  const response = await call('/api/auth/refresh', { method: 'POST' });
  assert.equal(response.status, 404);
});

test('CSRF: a state-changing request from another origin is blocked even with a valid cookie', async () => {
  const { cookie } = await register();
  const blocked = await call('/api/auth/logout', {
    method: 'POST',
    cookie,
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(blocked.status, 403);
  // and the session was not touched
  assert.equal((await call('/api/auth/me', { cookie })).status, 200);
});

test('a protected route accepts the session cookie', async () => {
  const { cookie } = await register();
  const response = await call('/api/user/bookings', { cookie });
  assert.notEqual(response.status, 401);
  assert.equal((await call('/api/user/bookings')).status, 401);
});
