import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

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

const credentials = { email: 'ada@example.com', password: 'secret1' };

const call = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token, headers, ...rest } = init;
  return fetch(`${base}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers as Record<string, string>),
    },
  });
};

const register = async () => {
  const response = await call('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Ada Lovelace', ...credentials }),
  });
  const body = (await response.json()) as { token: string; user: { email: string } };
  return { response, body, token: body.token };
};

test('register returns the user and a JWT, and sets no cookie', async () => {
  const { response, body } = await register();
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(body.user.email, 'ada@example.com');
  assert.equal(body.token.split('.').length, 3);
});

test('the token restores the user via /me (this is what a page reload does)', async () => {
  const { token } = await register();
  const me = await call('/api/auth/me', { token });
  assert.equal(me.status, 200);
  const body = (await me.json()) as { user: { email: string } };
  assert.equal(body.user.email, 'ada@example.com');
});

test('/me without a token, or with a forged or non-Bearer credential, is 401', async () => {
  assert.equal((await call('/api/auth/me')).status, 401);
  assert.equal((await call('/api/auth/me', { token: 'forged-value' })).status, 401);

  const { token } = await register();
  const basic = await call('/api/auth/me', { headers: { Authorization: `Basic ${token}` } });
  assert.equal(basic.status, 401);

  const cookieOnly = await call('/api/auth/me', { headers: { Cookie: `qs_session=${token}` } });
  assert.equal(cookieOnly.status, 401, 'cookies no longer authenticate');
});

test('login returns a working token', async () => {
  await register();
  const login = await call('/api/auth/login', { method: 'POST', body: JSON.stringify(credentials) });
  assert.equal(login.status, 200);
  const { token } = (await login.json()) as { token: string };
  assert.equal((await call('/api/auth/me', { token })).status, 200);
});

test('wrong password is 401 and returns no token', async () => {
  await register();
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ ...credentials, password: 'wrong-password' }),
  });
  assert.equal(login.status, 401);
  const body = (await login.json()) as Record<string, unknown>;
  assert.equal('token' in body, false);
});

test('the refresh and logout endpoints are gone (logout is the client dropping its token)', async () => {
  assert.equal((await call('/api/auth/refresh', { method: 'POST' })).status, 404);
  assert.equal((await call('/api/auth/logout', { method: 'POST' })).status, 404);
});

test('a protected route accepts the Bearer token', async () => {
  const { token } = await register();
  const response = await call('/api/user/bookings', { token });
  assert.notEqual(response.status, 401);
  assert.equal((await call('/api/user/bookings')).status, 401);
});
