import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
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
    handler(req, {} as Response, (arg?: unknown) => resolve(arg));
  });

const bearerReq = (token?: string, scheme = 'Bearer'): Request =>
  ({ get: (name: string) => (name.toLowerCase() === 'authorization' && token ? `${scheme} ${token}` : undefined) }) as unknown as Request;

test('register stores a hashed password, lowercases the email, and returns a JWT', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { user, token } = await authService.register({ ...registerInput, email: 'Ada@Example.com' });

  assert.equal(user.email, 'ada@example.com');
  assert.equal(user.role, 'user');
  assert.equal(token.split('.').length, 3, 'token is a three-part JWT');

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
  assert.ok(ok.token);

  await assert.rejects(
    () => authService.login({ email: registerInput.email, password: 'wrong-password' }),
    (error: { statusCode?: number }) => error.statusCode === 401
  );
});

test('the token carries the user id and role and expires in 7 days', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { tokenService } = await import('../src/modules/auth/token.service.js');
  const { user, token } = await authService.register(registerInput);

  assert.deepEqual(tokenService.verify(token), { sub: user._id, role: 'user' });

  const claims = jwt.decode(token) as { iat: number; exp: number };
  assert.equal(claims.exp - claims.iat, 7 * 24 * 60 * 60);
});

test('verify rejects forged, tampered, expired and algorithm-swapped tokens', async () => {
  const { tokenService } = await import('../src/modules/auth/token.service.js');
  const { env } = await import('../src/config/env.js');
  const valid = tokenService.sign({ _id: 'user-1', role: 'user' });

  assert.ok(tokenService.verify(valid));
  assert.equal(tokenService.verify('not-a-jwt'), null);

  // signed with another secret
  assert.equal(tokenService.verify(jwt.sign({ role: 'admin' }, 'x'.repeat(40), { subject: 'user-1' })), null);

  // payload edited after signing: promote to admin while keeping the old signature
  const [header, , signature] = valid.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: 'user-1', role: 'admin' })).toString('base64url');
  assert.equal(tokenService.verify(`${header}.${forgedPayload}.${signature}`), null);

  // alg "none"
  assert.equal(tokenService.verify(jwt.sign({ role: 'admin' }, '', { algorithm: 'none', subject: 'user-1' })), null);

  // expired
  const expired = jwt.sign({ role: 'user' }, env.JWT_SECRET, { subject: 'user-1', expiresIn: -10 });
  assert.equal(tokenService.verify(expired), null);

  // valid signature but unknown role or missing subject
  assert.equal(tokenService.verify(jwt.sign({ role: 'root' }, env.JWT_SECRET, { subject: 'user-1' })), null);
  assert.equal(tokenService.verify(jwt.sign({ role: 'user' }, env.JWT_SECRET)), null);
});

test('protect attaches req.user for a valid Bearer token and rejects otherwise', async () => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { protect, optionalProtect, protectAdmin } = await import('../src/middlewares/auth.middleware.js');
  const { user, token } = await authService.register(registerInput);

  const req = bearerReq(token);
  assert.equal(await run(protect, req), undefined);
  assert.equal(req.user?.sub, user._id);
  assert.equal(req.user?.role, 'user');

  assert.equal(statusOf(await run(protect, bearerReq())), 401);
  assert.equal(statusOf(await run(protect, bearerReq('not-a-real-token'))), 401);
  assert.equal(statusOf(await run(protect, bearerReq(token, 'Basic'))), 401, 'only the Bearer scheme is accepted');

  const guest = bearerReq();
  assert.equal(await run(optionalProtect, guest), undefined);
  assert.equal(guest.user, undefined);

  const badToken = bearerReq('not-a-real-token');
  assert.equal(await run(optionalProtect, badToken), undefined, 'a bad token is treated as a guest here');
  assert.equal(badToken.user, undefined);

  // a plain user must not pass the admin guard
  const adminReq = bearerReq(token);
  const [, requireAdmin] = protectAdmin;
  assert.ok(requireAdmin);
  await run(protect, adminReq);
  assert.equal(statusOf(await run(requireAdmin, adminReq)), 403);
});

test('an admin token passes the admin guard', async () => {
  const { tokenService } = await import('../src/modules/auth/token.service.js');
  const { protectAdmin } = await import('../src/middlewares/auth.middleware.js');
  const [protect, requireAdmin] = protectAdmin;
  assert.ok(requireAdmin);

  const req = bearerReq(tokenService.sign({ _id: 'admin-1', role: 'admin' }));
  await run(protect as RequestHandler, req);
  assert.equal(await run(requireAdmin, req), undefined);
});
