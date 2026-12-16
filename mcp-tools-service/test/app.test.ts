import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
let httpServer: Server;
let baseUrl: string;

before(async () => {
  testDb = await startTestDb();
  const { app } = await import('../src/app.js');
  httpServer = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
});

after(async () => {
  const { closeMcpSessions } = await import('../src/app.js');
  await closeMcpSessions();
  httpServer.closeAllConnections();
  await new Promise((resolve) => httpServer.close(resolve));
  await testDb.stop();
  await (await import('../src/config/db.js')).closeDb();
});

test('GET /health reports the eight tools', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.status, 'healthy');
  assert.equal(body.service, 'quickshow-mcp-tools');
  assert.equal(body.transport, 'sse');
  assert.equal(body.toolCount, 8);
  assert.deepEqual(body.tools, [
    'list_all_movies',
    'list_movies_by_genre',
    'get_movie_details',
    'search_upcoming_shows',
    'check_show_availability',
    'suggest_contiguous_seats',
    'prepare_booking_summary',
    'get_my_bookings',
  ]);
  assert.ok(!Number.isNaN(Date.parse(String(body.timestamp))));
});

test('POST /messages validates the session id', async () => {
  const missing = await fetch(`${baseUrl}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(missing.status, 400);
  const unknown = await fetch(`${baseUrl}/messages?sessionId=nope`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(unknown.status, 404);
});

test('unknown routes return the JSON 404', async () => {
  const response = await fetch(`${baseUrl}/nope`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { success: false, error: 'Cannot GET /nope' });
});

test('SSE transport serves a tool call end to end', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js');
  const client = new Client({ name: 'sse-test', version: '0.0.0' });
  await client.connect(new SSEClientTransport(new URL(`${baseUrl}/sse`)));
  const listed = await client.listTools();
  assert.equal(listed.tools.length, 8);
  const result = await client.callTool({ name: 'list_all_movies', arguments: {} });
  const [block] = result.content as { type: string; text: string }[];
  assert.equal(JSON.parse(block?.text ?? '{}').success, true);
  await client.close();
});
