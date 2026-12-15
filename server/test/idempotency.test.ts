import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import type { Request, Response } from 'express';
import { startTestDb, type TestDb } from './helpers/test-db.js';

const testDb: TestDb = await startTestDb();
const { idempotencyService } = await import('../src/modules/idempotency/idempotency.service.js');
const { idempotencyMiddleware } = await import('../src/modules/idempotency/idempotency.middleware.js');
const { db } = await import('../src/config/db.js');
const { sql } = await import('drizzle-orm');

beforeEach(() => testDb.reset());
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

test('Idempotency Service: First request acquires lock, second identical request returns cached result', async () => {
  const key = 'idem_test_key_123';
  const hash = idempotencyService.hashRequest('POST', '/api/bookings/create', { showId: 'show_1', selectedSeats: ['A1', 'A2'] });

  assert.equal((await idempotencyService.acquire(key, hash)).status, 'NEW');
  assert.equal((await idempotencyService.acquire(key, hash)).status, 'IN_PROGRESS');

  const mockResponse = { success: true, bookingId: 'booking_999', amount: 500 };
  await idempotencyService.complete(key, 201, mockResponse);

  const second = await idempotencyService.acquire(key, hash);
  assert.equal(second.status, 'CACHED');
  assert.ok(second.status === 'CACHED');
  assert.equal(second.record.responseStatus, 201);
  assert.deepEqual(second.record.responseBody, mockResponse);
});

test('Idempotency Service: Reject mismatched payload for same key with HASH_MISMATCH', async () => {
  const key = 'idem_test_key_conflict';
  const hash1 = idempotencyService.hashRequest('POST', '/api/bookings/create', { seat: 'A1' });
  const hash2 = idempotencyService.hashRequest('POST', '/api/bookings/create', { seat: 'B2' });

  await idempotencyService.acquire(key, hash1);
  await idempotencyService.complete(key, 200, { ok: true });

  assert.equal((await idempotencyService.acquire(key, hash2)).status, 'HASH_MISMATCH');
});

test('Idempotency Service: abort releases the key so the client can retry', async () => {
  const hash = idempotencyService.hashRequest('POST', '/x', {});
  assert.equal((await idempotencyService.acquire('k_abort', hash)).status, 'NEW');
  await idempotencyService.abort('k_abort');
  assert.equal((await idempotencyService.acquire('k_abort', hash)).status, 'NEW');
});

test('Idempotency Service: concurrent acquires of one key produce exactly one NEW', async () => {
  const hash = idempotencyService.hashRequest('POST', '/x', {});
  const results = await Promise.all(Array.from({ length: 10 }, () => idempotencyService.acquire('k_race', hash)));
  assert.equal(results.filter((r) => r.status === 'NEW').length, 1);
  assert.equal(results.filter((r) => r.status === 'IN_PROGRESS').length, 9);
});

test('Idempotency Service: expired rows are ignored on read, reclaimable, and removed by purgeExpired', async () => {
  const hash = idempotencyService.hashRequest('POST', '/x', {});
  assert.equal((await idempotencyService.acquire('k_old', hash, 60_000)).status, 'NEW');
  await idempotencyService.complete('k_old', 200, { ok: true });
  await db.execute(sql`UPDATE idempotency_keys SET expires_at = now() - interval '1 minute' WHERE key = 'k_old'`);

  // Even with a different payload, an expired key is simply taken over.
  const otherHash = idempotencyService.hashRequest('POST', '/x', { different: true });
  assert.equal((await idempotencyService.acquire('k_old', otherHash)).status, 'NEW');

  await db.execute(sql`UPDATE idempotency_keys SET expires_at = now() - interval '1 minute' WHERE key = 'k_old'`);
  assert.equal(await idempotencyService.purgeExpired(), 1);
  const left = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM idempotency_keys`);
  assert.equal(left.rows[0]?.n, 0);
});

interface MockRes {
  res: Response;
  responded: Promise<void>;
  captured: { status: number | null; body: unknown };
}

const makeRes = (): MockRes => {
  const captured: MockRes['captured'] = { status: null, body: undefined };
  let resolve: () => void = () => undefined;
  const responded = new Promise<void>((r) => {
    resolve = r;
  });
  const res = {
    statusCode: 200,
    setHeader() {
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      captured.status = code;
      return res;
    },
    json(payload: unknown) {
      captured.body = payload;
      resolve();
      return res;
    },
  };
  return { res: res as unknown as Response, responded, captured };
};

const makeReq = (key: string, body: unknown): Request =>
  ({
    method: 'POST',
    originalUrl: '/api/reservations/hold',
    headers: { 'idempotency-key': key },
    body,
    user: { sub: 'user-1', role: 'user', iat: 0, exp: 0, iss: 'test' },
  }) as unknown as Request;

test('Idempotency Middleware: records the first response and replays it for a repeat without running the handler', async () => {
  const req = makeReq('idem_mw_test_456', { showId: 'show_7', seatIds: ['C1'] });

  const first = makeRes();
  let nextCalls = 0;
  await idempotencyMiddleware(req, first.res, () => {
    nextCalls += 1;
    first.res.status(201).json({ success: true, reservationId: 'res_abc' });
  });
  await first.responded;
  assert.equal(nextCalls, 1);
  assert.equal(first.captured.status, 201);

  const second = makeRes();
  let secondNext = 0;
  await idempotencyMiddleware(req, second.res, () => {
    secondNext += 1;
  });
  assert.equal(secondNext, 0, 'Next handler must not be executed on idempotent replay');
  assert.equal(second.captured.status, 201);
  assert.deepEqual(second.captured.body, { success: true, reservationId: 'res_abc' });
});

test('Idempotency Middleware: a failed (non-2xx) response releases the key', async () => {
  const req = makeReq('idem_mw_fail', { a: 1 });

  const first = makeRes();
  await idempotencyMiddleware(req, first.res, () => {
    first.res.status(409).json({ success: false });
  });
  await first.responded;

  const retry = makeRes();
  let retryNext = 0;
  await idempotencyMiddleware(req, retry.res, () => {
    retryNext += 1;
  });
  assert.equal(retryNext, 1, 'the retry must reach the handler again');
});

test('Idempotency Middleware: same key with another payload gets 422; keys are scoped per user', async () => {
  const first = makeRes();
  await idempotencyMiddleware(makeReq('idem_scope', { a: 1 }), first.res, () => {
    first.res.status(201).json({ ok: true });
  });
  await first.responded;

  const mismatch = makeRes();
  let mismatchError: { statusCode?: number; code?: string } | undefined;
  await idempotencyMiddleware(makeReq('idem_scope', { a: 2 }), mismatch.res, (error?: unknown) => {
    mismatchError = error as typeof mismatchError;
  });
  // The middleware hands the error to the global handler, which sends 422.
  assert.equal(mismatchError?.statusCode, 422);
  assert.equal(mismatchError?.code, 'IDEMPOTENCY_CONFLICT');

  const otherUser = makeRes();
  const otherReq = makeReq('idem_scope', { a: 1 });
  otherReq.user = { sub: 'user-2', role: 'user', sessionId: 'session-2' };
  let ran = 0;
  await idempotencyMiddleware(otherReq, otherUser.res, () => {
    ran += 1;
  });
  assert.equal(ran, 1, 'another user must not see user-1 cached response');
});
