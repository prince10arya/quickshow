import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';

// Pin the mode: in development the handler adds stack traces to 500 bodies, and a local .env must not decide the result.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';

const { default: express } = await import('express');
const { requestId } = await import('../src/middlewares/request-id.middleware.js');
const { globalErrorHandler, notFoundHandler } = await import('../src/middlewares/error.middleware.js');
const { ApiError } = await import('../src/utils/api-error.js');

/** A small app with the real middleware chain and routes that fail in every way a real handler can. */
let server: Server;
let base = '';
const errorLogs: unknown[][] = [];
const originalConsoleError = console.error;

before(() => {
  console.error = (...args: unknown[]) => {
    errorLogs.push(args);
  };
  const app = express();
  app.use(requestId);
  app.use(express.json({ limit: '1kb' }));
  app.post('/echo', (req, res) => {
    res.json(req.body);
  });
  app.get('/bug', () => {
    throw new TypeError("Cannot read properties of undefined (reading 'id')");
  });
  app.get('/async-bug', async () => {
    await Promise.resolve();
    throw new Error('Failed query: select * from users where token = $1\nparams: super-secret-token');
  });
  app.get('/db-down', async () => {
    throw new Error('Failed query: select 1', { cause: Object.assign(new Error('terminating connection'), { code: '57P01' }) });
  });
  app.get('/semantic', () => {
    throw ApiError.of('SEAT_ALREADY_BOOKED', { message: 'Seat A1 is already booked.' });
  });
  app.get('/stream-then-fail', (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: hello\n\n');
    throw new Error('provider exploded mid-stream');
  });
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(() => {
  console.error = originalConsoleError;
  server.close();
});

const json = async (response: Response) => (await response.json()) as Record<string, unknown>;

describe('global error handling over HTTP', () => {
  it('a bug returns 500 with a generic message, a request id, and no internals', async () => {
    errorLogs.length = 0;
    const response = await fetch(`${base}/bug`);
    const body = await json(response);
    assert.equal(response.status, 500);
    assert.equal(body.code, 'INTERNAL_ERROR');
    assert.equal(body.message, 'Something went wrong on our side. Please try again later.');
    assert.doesNotMatch(JSON.stringify(body), /Cannot read properties/);

    const id = response.headers.get('x-request-id');
    assert.ok(id);
    assert.equal(body.requestId, id, 'the body and header carry the same id');

    // ...and the log has everything needed to find the bug, tagged with the same id.
    const logged = JSON.stringify(errorLogs, (_k, v) => (v instanceof Error ? v.message : v));
    assert.match(logged, /Cannot read properties/);
    assert.match(logged, new RegExp(id));
  });

  it('an async bug is caught too (Express 5) and never leaks SQL or params', async () => {
    const response = await fetch(`${base}/async-bug`);
    const body = await json(response);
    assert.equal(response.status, 500);
    assert.doesNotMatch(JSON.stringify(body), /super-secret-token|Failed query/);
  });

  it('a database outage is 503 with Retry-After, not 500', async () => {
    const response = await fetch(`${base}/db-down`);
    const body = await json(response);
    assert.equal(response.status, 503);
    assert.equal(body.code, 'DATABASE_UNAVAILABLE');
    assert.equal(response.headers.get('retry-after'), '5');
  });

  it('a semantic error keeps its status, code and message', async () => {
    const response = await fetch(`${base}/semantic`);
    assert.equal(response.status, 409);
    const body = await json(response);
    assert.equal(body.code, 'SEAT_ALREADY_BOOKED');
    assert.equal(body.message, 'Seat A1 is already booked.');
  });

  it('malformed JSON is 400 MALFORMED_JSON, not 500', async () => {
    const response = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": ',
    });
    assert.equal(response.status, 400);
    assert.equal((await json(response)).code, 'MALFORMED_JSON');
  });

  it('an oversized body is 413 PAYLOAD_TOO_LARGE', async () => {
    const response = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(5000) }),
    });
    assert.equal(response.status, 413);
    assert.equal((await json(response)).code, 'PAYLOAD_TOO_LARGE');
  });

  it('an unknown route is 404 ROUTE_NOT_FOUND', async () => {
    const response = await fetch(`${base}/nope`);
    assert.equal(response.status, 404);
    assert.equal((await json(response)).code, 'ROUTE_NOT_FOUND');
  });

  it('keeps a safe incoming X-Request-Id and replaces an unsafe one', async () => {
    const kept = await fetch(`${base}/semantic`, { headers: { 'X-Request-Id': 'edge-abc_123' } });
    assert.equal(kept.headers.get('x-request-id'), 'edge-abc_123');
    assert.equal((await json(kept)).requestId, 'edge-abc_123');

    const replaced = await fetch(`${base}/semantic`, { headers: { 'X-Request-Id': 'bad id\nwith newline'.replace('\n', ' ') } });
    assert.notEqual(replaced.headers.get('x-request-id'), 'bad id with newline');
    await replaced.text();
  });

  it('a failure after the headers were sent (SSE) does not try to write JSON', async () => {
    const response = await fetch(`${base}/stream-then-fail`).catch((error: unknown) => error);
    if (response instanceof Response) {
      assert.equal(response.status, 200);
      const text = await response.text().catch(() => '');
      assert.doesNotMatch(text, /INTERNAL_ERROR/);
    }
  });
});
