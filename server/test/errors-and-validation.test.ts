import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { z } from 'zod';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';

const { ApiError } = await import('../src/utils/api-error.js');
const { globalErrorHandler, notFoundHandler } = await import('../src/middlewares/error.middleware.js');
const { validate, getValidated } = await import('../src/middlewares/validate.middleware.js');

interface Captured {
  status: number | null;
  body: Record<string, unknown> | null;
}

const mockResponse = (captured: Captured): Response =>
  ({
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      captured.body = body;
      return this;
    },
  }) as unknown as Response;

const runError = (error: unknown): Captured => {
  const captured: Captured = { status: null, body: null };
  globalErrorHandler(error, {} as Request, mockResponse(captured), () => undefined);
  return captured;
};

test('ApiError sets status, code and operational flag', () => {
  const error = new ApiError(500, 'Something went wrong', 'SERVER_ERROR');
  assert.equal(error.statusCode, 500);
  assert.equal(error.code, 'SERVER_ERROR');
  assert.equal(error.status, 'error');
  assert.equal(error.isOperational, true);
});

test('ApiError factories use the expected status codes', () => {
  assert.equal(ApiError.badRequest('x').statusCode, 400);
  assert.equal(ApiError.unauthorized().statusCode, 401);
  assert.equal(ApiError.forbidden().statusCode, 403);
  assert.equal(ApiError.notFound('Movie not found').statusCode, 404);
  assert.equal(ApiError.conflict('Seat taken').statusCode, 409);
  assert.equal(ApiError.tooManyRequests().statusCode, 429);
  const unavailable = ApiError.serviceUnavailable('MCP service down');
  assert.equal(unavailable.statusCode, 503);
  assert.equal(unavailable.code, 'SERVICE_UNAVAILABLE');
});

test('globalErrorHandler formats an ApiError response', () => {
  const { status, body } = runError(ApiError.badRequest('Invalid selection', [{ field: 'seat', message: 'occupied' }]));
  assert.equal(status, 400);
  assert.equal(body?.success, false);
  assert.equal(body?.message, 'Invalid selection');
  assert.equal(body?.code, 'BAD_REQUEST');
  assert.deepEqual(body?.errors, [{ field: 'seat', message: 'occupied' }]);
});

test('globalErrorHandler maps Postgres unique violations (also when wrapped by drizzle) to 409', () => {
  const pgError = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
  const wrapped = Object.assign(new Error('Failed query'), { cause: pgError });
  assert.equal(runError(pgError).status, 409);
  assert.equal(runError(wrapped).status, 409);
  assert.equal(runError(wrapped).body?.code, 'DUPLICATE_KEY');
});

test('globalErrorHandler maps an invalid uuid (22P02) to 400 and JWT errors to 401', () => {
  assert.equal(runError(Object.assign(new Error('bad uuid'), { code: '22P02' })).status, 400);
  assert.equal(runError(Object.assign(new Error('jwt malformed'), { name: 'JsonWebTokenError' })).status, 401);
  assert.equal(runError(Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' })).body?.code, 'TOKEN_EXPIRED');
});

test('globalErrorHandler turns unknown errors into a 500 without leaking details', () => {
  const { status, body } = runError(new Error('boom'));
  assert.equal(status, 500);
  assert.equal(body?.success, false);
  assert.equal(body?.stack, undefined);
});

test('notFoundHandler passes a 404 ApiError to next', () => {
  let received: unknown;
  notFoundHandler({ method: 'GET', originalUrl: '/api/non-existent' } as Request, {} as Response, (error) => {
    received = error;
  });
  assert.ok(received instanceof ApiError);
  assert.equal(received.statusCode, 404);
  assert.equal(received.code, 'ROUTE_NOT_FOUND');
  assert.equal(received.message, 'Cannot GET /api/non-existent');
});

test('validate stores parsed values and getValidated returns them typed', () => {
  const schemas = {
    body: z.object({ name: z.string().trim().min(2), qty: z.coerce.number().int().positive() }),
    params: z.object({ id: z.uuid() }),
  };
  const req = {
    body: { name: '  Ada  ', qty: '3' },
    params: { id: '7d4f1a3e-84b5-4f58-9e0b-1d6f6f0b7c11' },
    query: {},
  } as unknown as Request;
  let nextArg: unknown = 'not called';
  validate(schemas)(req, {} as Response, (arg) => {
    nextArg = arg;
  });
  assert.equal(nextArg, undefined);
  const { body, params } = getValidated<typeof schemas>(req);
  assert.deepEqual(body, { name: 'Ada', qty: 3 });
  assert.equal(params.id, '7d4f1a3e-84b5-4f58-9e0b-1d6f6f0b7c11');
});

test('validate forwards a 400 ApiError listing every invalid field with its location', () => {
  const schemas = { body: z.object({ email: z.email(), qty: z.number().min(1) }) };
  const req = { body: { email: 'nope', qty: 0 }, params: {}, query: {} } as unknown as Request;
  let nextArg: unknown;
  validate(schemas)(req, {} as Response, (arg) => {
    nextArg = arg;
  });
  assert.ok(nextArg instanceof ApiError);
  assert.equal(nextArg.statusCode, 400);
  assert.deepEqual(
    nextArg.details?.map((detail) => [detail.field, detail.location]),
    [
      ['email', 'body'],
      ['qty', 'body'],
    ]
  );
});
