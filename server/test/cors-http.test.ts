import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { startTestDb, type TestDb } from './helpers/test-db.js';

// Two deployed clients, one written with a trailing slash the way people paste it into a dashboard.
process.env.CLIENT_URL = 'https://app.test/, https://admin.test';
const testDb: TestDb = await startTestDb();
const { createApp } = await import('../src/app.js');

let server: Server;
let base = '';
before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(async () => {
  server.close();
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const preflight = (origin: string) =>
  fetch(`${base}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });

test('a CLIENT_URL with a trailing slash still allows the real browser origin', async () => {
  const response = await preflight('https://app.test');
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.test');
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});

test('every listed origin is allowed', async () => {
  const response = await preflight('https://admin.test');
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://admin.test');
});

test('an unlisted origin gets no CORS allow header', async () => {
  const response = await preflight('https://evil.test');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('the origin guard accepts every listed origin and blocks others', async () => {
  const post = (origin: string) =>
    fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'x' }),
    });
  assert.equal((await post('https://app.test')).status, 401, 'reaches the handler: bad credentials');
  assert.equal((await post('https://admin.test')).status, 401);
  assert.equal((await post('https://evil.test')).status, 403);
});
