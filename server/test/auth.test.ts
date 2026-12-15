import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Request, RequestHandler, Response } from 'express';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await testDb.reset();
});
after(async () => {
  await testDb.stop();
  const { closeDb } = await import('../src/config/db.js');
  await closeDb();
});

const registerInput = { name: 'Ada Lovelace', email: 'ada@example.com', password: 'secret1' };

test('register stores a hashed password, lowercases the email, and issues tokens', async () => {
  const { authService, verifyAccessToken } = await import('../src/modules/auth/auth.service.js');
  const { user, accessToken } = await authService.register({ ...registerInput, email: 'Ada@Example.com' });

  assert.equal(user.email, 'ada@example.com');
  assert.equal(user.role, 'user');
  assert.equal(verifyAccessToken(accessToken).sub, user._id);

  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const stored = await db.execute<{ password_hash: string }>(sql`SELECT password_hash FROM users`);
  assert.notEqual(stored.rows[0]?.password_hash, registerInput.password);
});

test('register rejects a duplicate email regardless of case with 409', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  await authService.register(registerInput);
  await assert.rejects(
    () => authService.register({ ...registerInput, email: 'ADA@example.com' }),
    (error: { statusCode?: number }) => error.statusCode === 409
  );
});

test('login accepts the right password and rejects a wrong one with 401', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  await authService.register(registerInput);

  const ok = await authService.login({ email: registerInput.email, password: registerInput.password });
  assert.equal(ok.user.name, 'Ada Lovelace');
  assert.ok(!('passwordHash' in ok.user));

  await assert.rejects(
    () => authService.login({ email: registerInput.email, password: 'wrong-password' }),
    (error: { statusCode?: number }) => error.statusCode === 401
  );
});

test('refresh issues a new pair for a valid refresh token and rejects missing or bad tokens', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { refreshToken } = await authService.register(registerInput);

  const next = await authService.refresh(refreshToken);
  assert.ok(next.accessToken && next.refreshToken);

  await assert.rejects(() => authService.refresh(undefined), (e: { statusCode?: number }) => e.statusCode === 401);
  await assert.rejects(() => authService.refresh('garbage'), (e: { statusCode?: number }) => e.statusCode === 401);
});

test('protect attaches req.user for a valid bearer token and rejects otherwise', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { protect, optionalProtect, protectAdmin } = await import('../src/middlewares/auth.middleware.js');
  const { accessToken, user } = await authService.register(registerInput);

  const statusOf = (error: unknown): number | undefined => (error as { statusCode?: number } | undefined)?.statusCode;
  const run = (handler: RequestHandler, req: Request): { error: unknown } => {
    const outcome = { error: 'not called' as unknown };
    handler(req, {} as Response, (arg?: unknown) => {
      outcome.error = arg;
    });
    return outcome;
  };

  const req = { headers: { authorization: `Bearer ${accessToken}` } } as Request;
  assert.equal(run(protect, req).error, undefined);
  assert.equal(req.user?.sub, user._id);

  assert.equal(statusOf(run(protect, { headers: {} } as Request).error), 401);

  const guest = { headers: {} } as Request;
  assert.equal(run(optionalProtect, guest).error, undefined);
  assert.equal(guest.user, undefined);

  // a plain user must not pass the admin guard
  const adminReq = { headers: { authorization: `Bearer ${accessToken}` } } as Request;
  const [, requireAdmin] = protectAdmin;
  assert.ok(requireAdmin);
  run(protect, adminReq);
  assert.equal(statusOf(run(requireAdmin, adminReq).error), 403);
});
