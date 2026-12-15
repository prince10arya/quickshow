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

const statusOf = (error: unknown): number | undefined => (error as { statusCode?: number } | undefined)?.statusCode;

/** Runs a middleware to completion and returns what it passed to `next` (undefined = allowed). */
const run = (handler: RequestHandler, req: Request): Promise<unknown> =>
  new Promise((resolve) => {
    const res = { cookie: () => res } as unknown as Response;
    handler(req, res, (arg?: unknown) => resolve(arg));
  });

const cookieReq = (token?: string): Request =>
  ({ headers: {}, cookies: token ? { qs_session: token } : {} }) as unknown as Request;

test('register stores a hashed password, lowercases the email, and starts a session', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { user, session } = await authService.register({ ...registerInput, email: 'Ada@Example.com' });

  assert.equal(user.email, 'ada@example.com');
  assert.equal(user.role, 'user');
  assert.ok(session.token.length >= 40, 'token is long and random');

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
  assert.ok(ok.session.token);

  await assert.rejects(
    () => authService.login({ email: registerInput.email, password: 'wrong-password' }),
    (error: { statusCode?: number }) => error.statusCode === 401
  );
});

test('logout ends the session; a missing token is not an error', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  const { session } = await authService.register(registerInput);

  assert.ok(await sessionsService.authenticate(session.token));
  await authService.logout(session.token);
  assert.equal(await sessionsService.authenticate(session.token), null);
  await authService.logout(undefined);
});

test('protect attaches req.user for a valid session cookie and rejects otherwise', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { protect, optionalProtect, protectAdmin } = await import('../src/middlewares/auth.middleware.js');
  const { user, session } = await authService.register(registerInput);

  const req = cookieReq(session.token);
  assert.equal(await run(protect, req), undefined);
  assert.equal(req.user?.sub, user._id);
  assert.equal(req.user?.role, 'user');

  assert.equal(statusOf(await run(protect, cookieReq())), 401);
  assert.equal(statusOf(await run(protect, cookieReq('not-a-real-token'))), 401);

  const guest = cookieReq();
  assert.equal(await run(optionalProtect, guest), undefined);
  assert.equal(guest.user, undefined);

  // an Authorization header is ignored: only the cookie authenticates
  const bearerOnly = { headers: { authorization: `Bearer ${session.token}` }, cookies: {} } as unknown as Request;
  assert.equal(statusOf(await run(protect, bearerOnly)), 401);

  // a plain user must not pass the admin guard
  const adminReq = cookieReq(session.token);
  const [, requireAdmin] = protectAdmin;
  assert.ok(requireAdmin);
  await run(protect, adminReq);
  assert.equal(statusOf(await run(requireAdmin, adminReq)), 403);
});

test('a role change applies on the next request (role is read from users, not the cookie)', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { protectAdmin } = await import('../src/middlewares/auth.middleware.js');
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const { session } = await authService.register(registerInput);
  const [protect, requireAdmin] = protectAdmin;
  assert.ok(requireAdmin);

  const before = cookieReq(session.token);
  await run(protect, before);
  assert.equal(statusOf(await run(requireAdmin, before)), 403);

  await db.execute(sql`UPDATE users SET role = 'admin'`);
  const after = cookieReq(session.token);
  await run(protect, after);
  assert.equal(await run(requireAdmin, after), undefined);
});
