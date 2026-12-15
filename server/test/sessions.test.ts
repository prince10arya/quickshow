import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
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

const registerUser = async (email = 'ada@example.com') => {
  const { authService } = await import('../src/modules/auth/auth.service.js');
  return authService.register({ name: 'Ada Lovelace', email, password: 'secret1' });
};

const sessionRow = async (token: string) => {
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const { hashSessionToken } = await import('../src/modules/auth/sessions.service.js');
  const result = await db.execute<{ id: string; created_at: string; last_seen_at: string; expires_at: string }>(
    sql`SELECT id, created_at, last_seen_at, expires_at FROM sessions WHERE token_hash = ${hashSessionToken(token)}`
  );
  return result.rows[0];
};

const exec = async (statement: ReturnType<typeof import('drizzle-orm').sql>) => {
  const { db } = await import('../src/config/db.js');
  await db.execute(statement);
};

test('only the hash of the token is stored, never the token', async () => {
  const { session } = await registerUser();
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const all = await db.execute<{ token_hash: string }>(sql`SELECT token_hash FROM sessions`);
  assert.equal(all.rows.length, 1);
  assert.notEqual(all.rows[0]?.token_hash, session.token);
  assert.match(all.rows[0]?.token_hash ?? '', /^[0-9a-f]{64}$/);
});

test('authenticate returns the user and role for a live session', async () => {
  const { user, session } = await registerUser();
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  const result = await sessionsService.authenticate(session.token);
  assert.equal(result?.user.sub, user._id);
  assert.equal(result?.user.role, 'user');
  assert.equal(result?.renewed, false, 'a fresh session is not rewritten');
});

test('authenticate returns null for an unknown token', async () => {
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  assert.equal(await sessionsService.authenticate('nope'), null);
});

test('an expired session is rejected', async () => {
  const { session } = await registerUser();
  const { sql } = await import('drizzle-orm');
  await exec(sql`UPDATE sessions SET expires_at = now() - interval '1 second'`);
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  assert.equal(await sessionsService.authenticate(session.token), null);
});

test('each login gets its own session; destroy ends only that one', async () => {
  await registerUser();
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  const first = await authService.login({ email: 'ada@example.com', password: 'secret1' });
  const second = await authService.login({ email: 'ada@example.com', password: 'secret1' });
  assert.notEqual(first.session.token, second.session.token);

  await sessionsService.destroy(first.session.token);
  assert.equal(await sessionsService.authenticate(first.session.token), null);
  assert.ok(await sessionsService.authenticate(second.session.token));
});

test('destroyAllForUser logs the user out everywhere and leaves other users alone', async () => {
  const ada = await registerUser('ada@example.com');
  const grace = await registerUser('grace@example.com');
  const { authService } = await import('../src/modules/auth/auth.service.js');
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  const second = await authService.login({ email: 'ada@example.com', password: 'secret1' });

  assert.equal(await sessionsService.destroyAllForUser(ada.user._id), 2);
  assert.equal(await sessionsService.authenticate(ada.session.token), null);
  assert.equal(await sessionsService.authenticate(second.session.token), null);
  assert.ok(await sessionsService.authenticate(grace.session.token));
});

test('sliding expiry: use after the touch interval extends the session and asks for a new cookie', async () => {
  const { session } = await registerUser();
  const { sql } = await import('drizzle-orm');
  await exec(sql`UPDATE sessions SET last_seen_at = now() - interval '2 hours', expires_at = now() + interval '1 day'`);
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');

  const result = await sessionsService.authenticate(session.token);
  assert.equal(result?.renewed, true);
  const msLeft = (result?.expiresAt.getTime() ?? 0) - Date.now();
  assert.ok(msLeft > 6.9 * 24 * 3600 * 1000, 'expiry moves back out to about 7 days');

  const row = await sessionRow(session.token);
  assert.ok(new Date(row?.last_seen_at ?? 0).getTime() > Date.now() - 60_000, 'last_seen_at is refreshed');
});

test('sliding expiry never goes past 30 days from login', async () => {
  const { session } = await registerUser();
  const { sql } = await import('drizzle-orm');
  await exec(sql`
    UPDATE sessions
    SET created_at = now() - interval '29 days', last_seen_at = now() - interval '2 hours',
        expires_at = now() + interval '1 hour'
  `);
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  const result = await sessionsService.authenticate(session.token);
  const msLeft = (result?.expiresAt.getTime() ?? 0) - Date.now();
  assert.ok(msLeft <= 1.05 * 24 * 3600 * 1000, `capped near 1 day, got ${msLeft}ms`);
  assert.ok(msLeft > 0.9 * 24 * 3600 * 1000);
});

test('recent use does not write to the database', async () => {
  const { session } = await registerUser();
  const before = await sessionRow(session.token);
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  await sessionsService.authenticate(session.token);
  const after = await sessionRow(session.token);
  assert.equal(after?.last_seen_at, before?.last_seen_at);
});

test('purgeExpired deletes only expired sessions', async () => {
  const stale = await registerUser('a@example.com');
  const live = await registerUser('b@example.com');
  const { db } = await import('../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  await db.execute(sql`
    UPDATE sessions SET expires_at = now() - interval '1 minute'
    WHERE user_id = ${stale.user._id}::uuid
  `);
  const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
  assert.equal(await sessionsService.purgeExpired(), 1);
  assert.ok(await sessionsService.authenticate(live.session.token));
});

test('deleting a user deletes their sessions (ON DELETE CASCADE)', async () => {
  const { user, session } = await registerUser();
  const { sql } = await import('drizzle-orm');
  await exec(sql`DELETE FROM users WHERE id = ${user._id}::uuid`);
  assert.equal(await sessionRow(session.token), undefined);
});
