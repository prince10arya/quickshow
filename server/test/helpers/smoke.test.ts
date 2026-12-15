import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb, type TestDb } from './test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
after(async () => {
  await testDb.stop();
  const { closeDb } = await import('../../src/config/db.js');
  await closeDb();
});

test('test db boots, migrates, and serves queries over the pg driver', async () => {
  const { db } = await import('../../src/config/db.js');
  const { sql } = await import('drizzle-orm');
  const result = await db.execute<{ n: number; ts: Date; num: string }>(
    sql`select 1::int as n, now() as ts, 1.50::numeric(10,2) as num`
  );
  console.log(JSON.stringify(result.rows[0]), typeof result.rows[0]?.ts, typeof result.rows[0]?.num);
  const tables = await db.execute<{ c: number }>(sql`select count(*)::int as c from pg_tables where schemaname='public'`);
  assert.ok((tables.rows[0]?.c ?? 0) >= 18);
});
