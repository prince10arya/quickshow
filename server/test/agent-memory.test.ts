import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb } from './helpers/test-db.js';
import type {
  ConversationSummaryRecord,
  SummarizableMessage,
} from '../src/modules/memory/memory.types.js';

const testDb = await startTestDb(); // BEFORE importing anything that imports config/env or config/db
const { db, closeDb } = await import('../src/config/db.js');
const { sql } = await import('drizzle-orm');
const { memoryRepository } = await import('../src/modules/memory/memory.repository.js');
const { userPreferenceRepository } = await import('../src/modules/memory/user-preference.repository.js');
const { MemoryVectorStore } = await import('../src/modules/memory/memory.vector-store.js');
const { MemoryRetriever } = await import('../src/modules/memory/memory.retriever.js');
const { MemoryExtractor } = await import('../src/modules/memory/memory.extractor.js');
const { ConversationSummaryService, SUMMARY_THRESHOLD } = await import('../src/modules/memory/memory.summary.js');
const { INTENT_TYPES, EMBEDDING_DIMENSIONS } = await import('../src/modules/memory/memory.types.js');
const { ApiError } = await import('../src/utils/api-error.js');

after(async () => {
  await testDb.stop();
  await closeDb();
});

let userA = '';
let userB = '';

const insertUser = async (name: string): Promise<string> => {
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO users (name, email, password_hash) VALUES (${name}, ${`${name}@example.com`}, 'hash') RETURNING id
  `);
  return (result.rows[0] as { id: string }).id;
};

/**
 * The PGlite socket server drops the client connection after a statement error (for example a CHECK violation), so the
 * next query on the pool fails once with ECONNRESET. Ping until the pool has reconnected before each test.
 */
const awaitHealthyConnection = async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db.execute(sql`SELECT 1`);
      return;
    } catch {
      /* the broken connection is discarded by the pool; retry */
    }
  }
  throw new Error('database connection did not recover');
};

/** Drizzle wraps driver errors in "Failed query"; the Postgres message is on `cause`. */
const matchesPgError = (pattern: RegExp) => (error: unknown) =>
  error instanceof Error && pattern.test(String((error as Error & { cause?: unknown }).cause ?? error.message));

beforeEach(async () => {
  await awaitHealthyConnection();
  await testDb.reset();
  userA = await insertUser('a');
  userB = await insertUser('b');
});

/** A sparse test vector: `{ 0: 0.6, 1: 0.8 }` has cosine similarity 0.6 to `{ 0: 1 }`. */
const vec = (parts: Record<number, number>): number[] => {
  const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const [axis, value] of Object.entries(parts)) v[Number(axis)] = value;
  return v;
};

const insertConversationWithMessage = async (userId: string) => {
  const conv = await db.execute<{ id: string }>(sql`
    INSERT INTO conversations (user_id) VALUES (${userId}::uuid) RETURNING id
  `);
  const conversationId = (conv.rows[0] as { id: string }).id;
  const msg = await db.execute<{ id: string }>(sql`
    INSERT INTO messages (conversation_id, role, content) VALUES (${conversationId}::uuid, 'user', 'hi there') RETURNING id
  `);
  return { conversationId, messageId: (msg.rows[0] as { id: string }).id };
};

const countRows = async (table: 'memories' | 'user_preferences', where = sql`TRUE`): Promise<number> => {
  const result = await db.execute<{ n: number }>(
    sql`SELECT COUNT(*)::int AS n FROM ${sql.raw(table)} WHERE ${where}`
  );
  return result.rows[0]?.n ?? 0;
};

const isBadRequest = (error: unknown) => error instanceof ApiError && error.statusCode === 400;

describe('memoryRepository: insert / update / delete', () => {
  test('create applies defaults and round-trips jsonb metadata', async () => {
    const memory = await memoryRepository.create({
      userId: userA,
      content: 'Loves IMAX',
      metadata: { tags: ['imax', 'big-screen'], nested: { n: 1 } },
    });
    assert.match(memory._id, /^[0-9a-f-]{36}$/);
    assert.equal(memory.userId, userA);
    assert.equal(memory.type, 'preference');
    assert.equal(memory.source, 'explicit');
    assert.equal(memory.confidence, 1);
    assert.equal(memory.importance, 0.5);
    assert.equal(memory.conversationId, null);
    assert.equal(memory.sourceMessageId, null);
    assert.deepEqual(memory.metadata, { tags: ['imax', 'big-screen'], nested: { n: 1 } });
    assert.ok(memory.createdAt instanceof Date);
    assert.ok(!Number.isNaN(memory.updatedAt.getTime()));
    assert.ok(!('embedding' in memory));
  });

  test('create stores linked conversation and message ids', async () => {
    const { conversationId, messageId } = await insertConversationWithMessage(userA);
    const memory = await memoryRepository.create({
      userId: userA,
      conversationId,
      sourceMessageId: messageId,
      type: 'fact',
      content: 'Has a kid',
      source: 'inferred',
      confidence: 0.7,
      importance: 0.3,
    });
    assert.equal(memory.conversationId, conversationId);
    assert.equal(memory.sourceMessageId, messageId);
    assert.equal(memory.type, 'fact');
    assert.equal(memory.source, 'inferred');
    assert.ok(Math.abs(memory.confidence - 0.7) < 1e-6);
  });

  test('create accepts a null / missing embedding', async () => {
    const a = await memoryRepository.create({ userId: userA, content: 'no embedding' });
    const b = await memoryRepository.create({ userId: userA, content: 'null embedding', embedding: null });
    assert.equal(await countRows('memories', sql`embedding IS NULL`), 2);
    assert.notEqual(a._id, b._id);
  });

  test('create rejects missing userId, out-of-range scores and bad embedding dimensions with a 400 ApiError', async () => {
    const bad = [
      { userId: '', content: 'x' },
      { userId: userA, content: 'x', confidence: 1.5 },
      { userId: userA, content: 'x', importance: -0.1 },
      { userId: userA, content: 'x', type: 'nonsense' as 'fact' },
      { userId: userA, content: '' },
      { userId: userA, content: 'x', embedding: [0.1, 0.2] },
    ];
    for (const input of bad) {
      await assert.rejects(() => memoryRepository.create(input), isBadRequest);
    }
    assert.equal(await countRows('memories'), 0);
  });

  test('database CHECK constraint enforces the score range even for raw inserts', async () => {
    await assert.rejects(
      () => db.execute(sql`INSERT INTO memories (user_id, content, confidence) VALUES (${userA}::uuid, 'x', 2)`),
      matchesPgError(/memories_score_range/)
    );
  });

  test('update patches fields, bumps updated_at, and is user scoped', async () => {
    const memory = await memoryRepository.create({ userId: userA, content: 'old', importance: 0.2 });
    await new Promise((resolve) => setTimeout(resolve, 5));

    const updated = await memoryRepository.update(memory._id, userA, {
      content: 'new',
      importance: 0.9,
      metadata: { k: 'v' },
    });
    assert.ok(updated);
    assert.equal(updated.content, 'new');
    assert.ok(Math.abs(updated.importance - 0.9) < 1e-6);
    assert.equal(updated.confidence, 1); // untouched
    assert.deepEqual(updated.metadata, { k: 'v' });
    assert.ok(updated.updatedAt.getTime() > memory.updatedAt.getTime());

    assert.equal(await memoryRepository.update(memory._id, userB, { content: 'hijack' }), null);
    assert.equal((await memoryRepository.findById(memory._id, userA))?.content, 'new');

    await assert.rejects(() => memoryRepository.update(memory._id, userA, { importance: 3 }), isBadRequest);
  });

  test('update can set and clear the embedding', async () => {
    const memory = await memoryRepository.create({ userId: userA, content: 'e' });
    await memoryRepository.update(memory._id, userA, { embedding: vec({ 0: 1 }) });
    assert.equal(await countRows('memories', sql`embedding IS NOT NULL`), 1);
    await memoryRepository.update(memory._id, userA, { embedding: null });
    assert.equal(await countRows('memories', sql`embedding IS NOT NULL`), 0);
  });

  test('delete is scoped to the owning user', async () => {
    const memory = await memoryRepository.create({ userId: userA, content: 'mine' });
    assert.equal(await memoryRepository.delete(memory._id, userB), false);
    assert.equal(await memoryRepository.delete(memory._id, userA), true);
    assert.equal(await memoryRepository.delete(memory._id, userA), false);
    assert.equal(await memoryRepository.delete('', userA), false);
  });

  test('upsertByContent dedupes identical user+type+content and keeps the stronger scores', async () => {
    const first = await memoryRepository.upsertByContent({
      userId: userA,
      type: 'preference',
      content: 'User prefers IMAX format movies.',
      confidence: 0.6,
      importance: 0.9,
    });
    const second = await memoryRepository.upsertByContent({
      userId: userA,
      type: 'preference',
      content: 'User prefers IMAX format movies.',
      confidence: 1,
      importance: 0.4,
    });
    assert.equal(second._id, first._id);
    assert.equal(second.confidence, 1);
    assert.ok(Math.abs(second.importance - 0.9) < 1e-6);

    // Different user, or different type, is a different memory.
    const otherUser = await memoryRepository.upsertByContent({
      userId: userB,
      type: 'preference',
      content: 'User prefers IMAX format movies.',
    });
    const otherType = await memoryRepository.upsertByContent({
      userId: userA,
      type: 'interest',
      content: 'User prefers IMAX format movies.',
    });
    assert.notEqual(otherUser._id, first._id);
    assert.notEqual(otherType._id, first._id);
    assert.equal(await countRows('memories'), 3);
  });
});

describe('memoryRepository: retrieval', () => {
  test('findByUser orders by importance desc then newest, honours minConfidence, type and limit', async () => {
    await memoryRepository.create({ userId: userA, content: 'low', importance: 0.1 });
    await memoryRepository.create({ userId: userA, content: 'high-old', importance: 0.9 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await memoryRepository.create({ userId: userA, content: 'high-new', importance: 0.9 });
    await memoryRepository.create({ userId: userA, content: 'unsure', importance: 1, confidence: 0.2 });
    await memoryRepository.create({ userId: userA, content: 'a-fact', type: 'fact', importance: 0.5 });

    const all = await memoryRepository.findByUser(userA);
    assert.deepEqual(
      all.map((m) => m.content),
      ['high-new', 'high-old', 'a-fact', 'low'] // 'unsure' excluded by the default minConfidence 0.5
    );

    const lowConf = await memoryRepository.findByUser(userA, { minConfidence: 0 });
    assert.equal(lowConf[0]?.content, 'unsure');

    assert.deepEqual(
      (await memoryRepository.findByUser(userA, { type: 'fact' })).map((m) => m.content),
      ['a-fact']
    );
    assert.equal((await memoryRepository.findByUser(userA, { limit: 2 })).length, 2);
    assert.deepEqual(await memoryRepository.findByUser(''), []);
  });

  test("findByUser never returns another user's memories", async () => {
    await memoryRepository.create({ userId: userA, content: 'A secret' });
    await memoryRepository.create({ userId: userB, content: 'B secret' });
    const a = await memoryRepository.findByUser(userA);
    const b = await memoryRepository.findByUser(userB);
    assert.deepEqual(
      a.map((m) => m.content),
      ['A secret']
    );
    assert.deepEqual(
      b.map((m) => m.content),
      ['B secret']
    );
    assert.equal(await memoryRepository.findById(a[0]!._id, userB), null);
  });

  test('searchByKeyword is case-insensitive, user scoped, and treats wildcards literally', async () => {
    await memoryRepository.create({ userId: userA, content: 'Loves Sci-Fi and IMAX' });
    await memoryRepository.create({ userId: userA, content: '100% fun_times' });
    await memoryRepository.create({ userId: userB, content: 'Sci-Fi for B' });

    assert.deepEqual(
      (await memoryRepository.searchByKeyword(userA, 'sci-fi')).map((m) => m.content),
      ['Loves Sci-Fi and IMAX']
    );
    assert.equal((await memoryRepository.searchByKeyword(userA, '%')).length, 1);
    assert.equal((await memoryRepository.searchByKeyword(userA, '_')).length, 1);
    assert.equal((await memoryRepository.searchByKeyword(userA, 'a_b')).length, 0);
    assert.deepEqual(await memoryRepository.searchByKeyword(userA, ''), []);
  });

  test('searchByEmbedding orders by cosine similarity, scores in [0,1], skips null embeddings and other users', async () => {
    await memoryRepository.create({ userId: userA, content: 'exact', embedding: vec({ 0: 1 }) });
    await memoryRepository.create({ userId: userA, content: 'close', embedding: vec({ 0: 0.6, 1: 0.8 }) });
    await memoryRepository.create({ userId: userA, content: 'orthogonal', embedding: vec({ 1: 1 }) });
    await memoryRepository.create({ userId: userA, content: 'no embedding' });
    await memoryRepository.create({ userId: userB, content: 'other user exact', embedding: vec({ 0: 1 }) });

    const hits = await memoryRepository.searchByEmbedding(userA, vec({ 0: 1 }), 10);
    assert.deepEqual(
      hits.map((m) => m.content),
      ['exact', 'close', 'orthogonal']
    );
    const [exact, close, orthogonal] = hits;
    assert.ok(Math.abs((exact?.score ?? 0) - 1) < 1e-5);
    assert.ok(Math.abs((close?.score ?? 0) - 0.6) < 1e-4);
    assert.ok(Math.abs(orthogonal?.score ?? 1) < 1e-5);
    assert.ok(hits.every((h) => h.userId === userA));

    assert.equal((await memoryRepository.searchByEmbedding(userA, vec({ 0: 1 }), 1)).length, 1);
    assert.deepEqual(await memoryRepository.searchByEmbedding(userA, []), []);
  });
});

describe('MemoryVectorStore', () => {
  test('returns similarity-ordered hits scoped to the user', async () => {
    await memoryRepository.create({ userId: userA, content: 'far', embedding: vec({ 2: 1 }) });
    await memoryRepository.create({ userId: userA, content: 'near', embedding: vec({ 0: 0.9, 2: 0.1 }) });
    await memoryRepository.create({ userId: userB, content: 'B near', embedding: vec({ 0: 1 }) });

    const store = new MemoryVectorStore();
    const hits = await store.search({ userId: userA, embedding: vec({ 0: 1 }), limit: 5 });
    assert.deepEqual(
      hits.map((h) => h.content),
      ['near', 'far']
    );
    assert.ok((hits[0]?.score ?? 0) > (hits[1]?.score ?? 1));
    assert.deepEqual(await store.search({ userId: '', embedding: vec({ 0: 1 }) }), []);
  });

  test('falls back to importance/recency when there is no embedding or it has the wrong dimension', async () => {
    await memoryRepository.create({ userId: userA, content: 'important', importance: 0.9 });
    await memoryRepository.create({ userId: userA, content: 'meh', importance: 0.1 });
    const store = new MemoryVectorStore();
    for (const embedding of [undefined, null, [], [0.1, 0.2, 0.3]]) {
      const hits = await store.search({ userId: userA, embedding, limit: 5 });
      assert.deepEqual(
        hits.map((h) => h.content),
        ['important', 'meh']
      );
    }
  });

  test('falls back when the vector query itself fails', async () => {
    await memoryRepository.create({ userId: userA, content: 'still here' });
    const store = new MemoryVectorStore({
      create: (data) => memoryRepository.create(data),
      findByUser: (userId, options) => memoryRepository.findByUser(userId, options),
      searchByKeyword: (userId, keyword, limit) => memoryRepository.searchByKeyword(userId, keyword, limit),
      searchByEmbedding: async () => {
        throw new Error('index missing');
      },
    });
    const hits = await store.search({ userId: userA, embedding: vec({ 0: 1 }) });
    assert.deepEqual(
      hits.map((h) => h.content),
      ['still here']
    );
  });
});

describe('userPreferenceRepository', () => {
  test('upsert inserts then updates the same (user_id, key, value, polarity) row via ON CONFLICT', async () => {
    const first = await userPreferenceRepository.upsertPreference({
      userId: userA,
      key: 'preferred_format',
      value: 'IMAX',
    });
    assert.ok(first);
    assert.equal(first.value, 'IMAX');
    assert.equal(first.source, 'explicit');
    assert.equal(first.confidence, 1);
    assert.equal(first.polarity, 'positive');
    assert.equal(first.status, 'active');
    assert.ok(first.lastConfirmedAt instanceof Date);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await userPreferenceRepository.upsertPreference({
      userId: userA,
      key: 'preferred_format',
      value: 'IMAX',
      confidence: 0.9,
    });
    assert.ok(second);
    assert.equal(second._id, first._id);
    assert.ok(Math.abs(second.confidence - 0.9) < 1e-6);
    assert.ok(second.updatedAt.getTime() > first.updatedAt.getTime());
    assert.equal(second.createdAt.getTime(), first.createdAt.getTime());

    assert.equal(await countRows('user_preferences'), 1);
  });

  test('a new value for a single-valued key retires the old one and keeps it as history', async () => {
    const { upsertPreference, getUserPreferences, getPreference } = userPreferenceRepository;
    const imax = await upsertPreference({ userId: userA, key: 'preferred_format', value: 'IMAX' });
    const fourDx = await upsertPreference({ userId: userA, key: 'preferred_format', value: '4DX' });
    assert.notEqual(fourDx?._id, imax?._id);

    assert.equal((await getPreference(userA, 'preferred_format'))?.value, '4DX');
    assert.deepEqual((await getUserPreferences(userA)).map((p) => p.value), ['4DX']);
    const all = await getUserPreferences(userA, { includeAll: true });
    assert.deepEqual(all.map((p) => [p.value, p.status]).sort(), [['4DX', 'active'], ['IMAX', 'inactive']]);

    // Going back to the old value reactivates its row instead of adding a duplicate.
    const back = await upsertPreference({ userId: userA, key: 'preferred_format', value: 'IMAX' });
    assert.equal(back?._id, imax?._id);
    assert.equal(back?.status, 'active');
    assert.deepEqual((await getUserPreferences(userA)).map((p) => p.value), ['IMAX']);
    assert.equal(await countRows('user_preferences'), 2);
  });

  test('multi-valued keys keep several active values', async () => {
    const { upsertPreference, getUserPreferences } = userPreferenceRepository;
    await upsertPreference({ userId: userA, key: 'preferred_genre', value: 'sci-fi' });
    await upsertPreference({ userId: userA, key: 'preferred_genre', value: 'comedy' });
    assert.deepEqual((await getUserPreferences(userA)).map((p) => p.value).sort(), ['comedy', 'sci-fi']);
  });

  test('a dislike is a negative row, and it retires the opposite statement about the same value', async () => {
    const { upsertPreference, getUserPreferences } = userPreferenceRepository;
    await upsertPreference({ userId: userA, key: 'preferred_genre', value: 'horror' });
    const dislike = await upsertPreference({ userId: userA, key: 'preferred_genre', value: 'horror', polarity: 'negative' });
    assert.equal(dislike?.polarity, 'negative');
    assert.deepEqual(
      (await getUserPreferences(userA)).map((p) => [p.value, p.polarity]),
      [['horror', 'negative']]
    );

    // Changing their mind again flips it back.
    await upsertPreference({ userId: userA, key: 'preferred_genre', value: 'horror' });
    assert.deepEqual(
      (await getUserPreferences(userA)).map((p) => [p.value, p.polarity]),
      [['horror', 'positive']]
    );
    assert.equal(await countRows('user_preferences'), 2);
  });

  test('explicit preference overrides inferred, inferred never overrides explicit', async () => {
    const { upsertPreference, getUserPreferences, getPreference } = userPreferenceRepository;
    const valueOf = async () => (await getUserPreferences(userA)).find((p) => p.key === 'preferred_format')?.value;

    await upsertPreference({ userId: userA, key: 'preferred_format', value: 'IMAX', source: 'explicit', confidence: 1 });
    assert.equal(await valueOf(), 'IMAX');

    const rejected = await upsertPreference({
      userId: userA,
      key: 'preferred_format',
      value: '2D',
      source: 'inferred',
      confidence: 0.6,
    });
    assert.equal(rejected?.value, 'IMAX'); // existing explicit row returned unchanged
    assert.equal(rejected?.source, 'explicit');
    assert.equal(await valueOf(), 'IMAX');

    await upsertPreference({ userId: userA, key: 'preferred_format', value: '4DX', source: 'explicit', confidence: 1 });
    assert.equal(await valueOf(), '4DX');

    // inferred can still replace inferred, and explicit can replace inferred
    await upsertPreference({ userId: userA, key: 'k', value: 1, source: 'inferred', confidence: 0.5 });
    await upsertPreference({ userId: userA, key: 'k', value: 2, source: 'inferred', confidence: 0.5 });
    assert.equal((await getPreference(userA, 'k'))?.value, 2);
    await upsertPreference({ userId: userA, key: 'k', value: 3, source: 'explicit' });
    assert.equal((await getPreference(userA, 'k'))?.value, 3);
  });

  test('stores any JSON value (string, number, boolean, null, array, object)', async () => {
    const values = ['IMAX', 42, true, null, ['a', 'b'], { time: 'evening', days: [6, 7] }];
    for (const [i, value] of values.entries()) {
      await userPreferenceRepository.upsertPreference({ userId: userA, key: `k${i}`, value });
    }
    for (const [i, value] of values.entries()) {
      assert.deepEqual((await userPreferenceRepository.getPreference(userA, `k${i}`))?.value, value);
    }
  });

  test('preferences are isolated per user and deletable', async () => {
    await userPreferenceRepository.upsertPreference({ userId: userA, key: 'preferred_genre', value: 'horror' });
    await userPreferenceRepository.upsertPreference({ userId: userB, key: 'preferred_genre', value: 'anime' });

    assert.equal((await userPreferenceRepository.getPreference(userA, 'preferred_genre'))?.value, 'horror');
    assert.equal((await userPreferenceRepository.getPreference(userB, 'preferred_genre'))?.value, 'anime');
    assert.equal((await userPreferenceRepository.getUserPreferences(userA)).length, 1);

    assert.equal(await userPreferenceRepository.deletePreference(userB, 'preferred_genre'), true);
    assert.equal(await userPreferenceRepository.deletePreference(userB, 'preferred_genre'), false);
    assert.equal((await userPreferenceRepository.getPreference(userA, 'preferred_genre'))?.value, 'horror');
  });

  test('empty userId/key are no-ops and an out-of-range confidence is rejected', async () => {
    assert.equal(await userPreferenceRepository.upsertPreference({ userId: '', key: 'k', value: 1 }), null);
    assert.equal(await userPreferenceRepository.upsertPreference({ userId: userA, key: '', value: 1 }), null);
    assert.deepEqual(await userPreferenceRepository.getUserPreferences(''), []);
    assert.equal(await userPreferenceRepository.getPreference(userA, ''), null);
    await assert.rejects(
      () => userPreferenceRepository.upsertPreference({ userId: userA, key: 'k', value: 1, confidence: 1.2 }),
      isBadRequest
    );
    await assert.rejects(
      () =>
        db.execute(
          sql`INSERT INTO user_preferences (user_id, key, value, confidence) VALUES (${userA}::uuid, 'x', '1', -1)`
        ),
      matchesPgError(/user_preferences_confidence_range/)
    );
  });
});

describe('MemoryRetriever', () => {
  test('strict user isolation for recommendation queries', async () => {
    await memoryRepository.create({ userId: userA, content: 'User A loves Sci-Fi movies and IMAX' });
    await memoryRepository.create({ userId: userB, content: 'User B prefers Romantic comedies only' });
    const retriever = new MemoryRetriever();

    const forA = await retriever.retrieve({
      userId: userA,
      query: 'What movie should I watch?',
      intent: INTENT_TYPES.RECOMMENDATION,
    });
    assert.equal(forA.length, 1);
    assert.equal(forA[0]?.userId, userA);
    assert.ok(forA[0]?.content.includes('User A'));

    const forB = await retriever.retrieve({
      userId: userB,
      query: 'Suggest something',
      intent: INTENT_TYPES.RECOMMENDATION,
    });
    assert.equal(forB.length, 1);
    assert.equal(forB[0]?.userId, userB);
    assert.ok(forB[0]?.content.includes('User B'));
  });

  test('booking_action intent skips memory retrieval entirely', async () => {
    await memoryRepository.create({ userId: userA, content: 'Preference: IMAX' });
    const results = await new MemoryRetriever().retrieve({
      userId: userA,
      query: 'Book two seats for Interstellar',
      intent: INTENT_TYPES.BOOKING_ACTION,
    });
    assert.deepEqual(results, []);
  });

  test('recommendation prefers a keyword match, then falls back to top memories', async () => {
    await memoryRepository.create({ userId: userA, content: 'Likes horror films', importance: 0.2 });
    await memoryRepository.create({ userId: userA, content: 'Likes comedy films', importance: 0.9 });
    const retriever = new MemoryRetriever();

    const byKeyword = await retriever.retrieve({
      userId: userA,
      query: 'any horror?',
      intent: INTENT_TYPES.RECOMMENDATION,
    });
    assert.deepEqual(
      byKeyword.map((m) => m.content),
      ['Likes horror films']
    );

    const fallback = await retriever.retrieve({
      userId: userA,
      query: 'zzzzzz qqqqqq',
      intent: INTENT_TYPES.RECOMMENDATION,
    });
    assert.deepEqual(
      fallback.map((m) => m.content),
      ['Likes comedy films', 'Likes horror films']
    );

    const general = await retriever.retrieve({ userId: userA, query: 'hello' });
    assert.equal(general[0]?.content, 'Likes comedy films');
    assert.deepEqual(await retriever.retrieve({ userId: '', query: 'x' }), []);
  });

  test('uses vector similarity when a query embedding is provided', async () => {
    await memoryRepository.create({ userId: userA, content: 'sci-fi', importance: 0.1, embedding: vec({ 0: 1 }) });
    await memoryRepository.create({ userId: userA, content: 'romance', importance: 0.9, embedding: vec({ 1: 1 }) });
    const hits = await new MemoryRetriever().retrieve({
      userId: userA,
      query: 'space',
      embedding: vec({ 0: 1 }),
      limit: 2,
    });
    assert.deepEqual(
      hits.map((m) => m.content),
      ['sci-fi', 'romance']
    );
  });

  test('never throws: repository failures and invalid ids yield an empty array', async () => {
    assert.deepEqual(await new MemoryRetriever().retrieve({ userId: 'not-a-uuid', query: 'anything' }), []);

    const boom = async (): Promise<never> => {
      throw new Error('boom');
    };
    const failing = new MemoryRetriever(null, { create: boom, findByUser: boom, searchByKeyword: boom });
    assert.deepEqual(await failing.retrieve({ userId: userA, query: 'x' }), []);
  });
});

describe('MemoryExtractor', () => {
  test('filters conversational noise', async () => {
    const extractor = new MemoryExtractor();
    for (const text of ['ok', 'thank you', 'sure!', 'show me', 'hi', '', '  ']) {
      assert.equal(extractor.isNoise(text), true, text);
    }
    assert.equal(extractor.isNoise(null), true);
    assert.equal(extractor.isNoise('I like action movies'), false);

    const result = await extractor.extractAndPersist({ userId: userA, text: 'ok thanks' });
    assert.deepEqual(result, []);
    assert.deepEqual(await userPreferenceRepository.getUserPreferences(userA), []);
  });

  test('captures explicit preferences into both preferences and memories', async () => {
    const { conversationId, messageId } = await insertConversationWithMessage(userA);
    const extractor = new MemoryExtractor();

    const result = await extractor.extractAndPersist({
      userId: userA,
      conversationId,
      messageId,
      text: 'I always prefer IMAX movies, and I love sci-fi. I usually watch evening shows',
    });
    assert.deepEqual(
      result.map((p) => [p.key, p.value]),
      [
        ['preferred_format', 'IMAX'],
        ['preferred_genre', 'sci-fi'],
        ['preferred_time', 'evening'],
      ]
    );

    const prefs = await userPreferenceRepository.getUserPreferences(userA);
    assert.deepEqual(Object.fromEntries(prefs.map((p) => [p.key, p.value])), {
      preferred_format: 'IMAX',
      preferred_genre: 'sci-fi',
      preferred_time: 'evening',
    });

    const memories = await memoryRepository.findByUser(userA);
    assert.deepEqual(
      memories.map((m) => [m.type, m.content]),
      [
        ['preference', 'User prefers IMAX format movies.'],
        ['interest', 'User prefers sci-fi movies.'],
        ['preference', 'User prefers evening shows.'],
      ]
    );
    assert.ok(memories.every((m) => m.conversationId === conversationId && m.sourceMessageId === messageId));
  });

  test('repeating a preference updates it without duplicating the memory', async () => {
    const extractor = new MemoryExtractor();
    await extractor.extractAndPersist({ userId: userA, text: 'I prefer imax' });
    await extractor.extractAndPersist({ userId: userA, text: 'I always prefer IMAX please' });
    await extractor.extractAndPersist({ userId: userA, text: 'I only watch in 4dx' });

    const memories = await memoryRepository.findByUser(userA);
    // Repeating IMAX adds no second sentence, and switching to 4DX replaces it: memory never claims both.
    assert.deepEqual(memories.map((m) => m.content), ['User prefers 4DX format movies.']);
    const prefs = await userPreferenceRepository.getUserPreferences(userA);
    assert.equal(prefs.length, 1);
    assert.equal(prefs[0]?.value, '4DX');
  });

  test('works with injected repositories (unit isolation)', async () => {
    const saved: { key: string; value: unknown }[] = [];
    const contents: string[] = [];
    const extractor = new MemoryExtractor({
      prefRepo: {
        upsertPreference: async (input) => {
          saved.push({ key: input.key, value: input.value });
          return null;
        },
      },
      memRepo: {
        upsertByContent: async (input) => {
          contents.push(input.content);
          return await memoryRepository.create({ ...input, userId: userA });
        },
      },
    });
    const res = await extractor.extractAndPersist({
      userId: userA,
      conversationId: null,
      messageId: null,
      text: 'I always prefer IMAX movies',
    });
    assert.equal(res.length, 1);
    assert.deepEqual(saved, [{ key: 'preferred_format', value: 'IMAX' }]);
    assert.deepEqual(contents, ['User prefers IMAX format movies.']);
  });
});

describe('ConversationSummaryService', () => {
  type StoredMessage = SummarizableMessage & { conversationId: string };

  class FakeMessageRepo {
    messages: StoredMessage[] = [];
    add(conversationId: string, content: string, bookingSummary?: SummarizableMessage['bookingSummary']) {
      this.messages.push({ _id: `msg_${this.messages.length + 1}`, conversationId, content, bookingSummary });
    }
    async getMessagesAfter(conversationId: string, afterId: string | null, limit: number) {
      let list = this.messages.filter((m) => m.conversationId === conversationId);
      if (afterId) {
        const idx = list.findIndex((m) => m._id === afterId);
        if (idx !== -1) list = list.slice(idx + 1);
      }
      return list.slice(0, limit);
    }
  }

  class FakeSummaryRepo {
    summaries = new Map<string, ConversationSummaryRecord>();
    async getSummary(conversationId: string) {
      return this.summaries.get(conversationId) ?? null;
    }
    async upsertSummary(conversationId: string, summary: string, summarizedUntilMessageId: string | null) {
      const version = (this.summaries.get(conversationId)?.version ?? 0) + 1;
      const doc = { conversationId, summary, summarizedUntilMessageId, version };
      this.summaries.set(conversationId, doc);
      return doc;
    }
  }

  test('threshold-based summarization', async () => {
    const msgRepo = new FakeMessageRepo();
    const summaryRepo = new FakeSummaryRepo();
    const service = new ConversationSummaryService({ summaryRepo, msgRepo });

    for (let i = 1; i <= SUMMARY_THRESHOLD - 1; i++) msgRepo.add('c1', `Message ${i} about Interstellar movie`);
    assert.equal(await service.shouldSummarize('c1'), false);
    assert.equal(await service.summarizeIfNeeded('c1'), null);

    msgRepo.add('c1', `Message ${SUMMARY_THRESHOLD} about Interstellar movie`);
    msgRepo.add('c1', 'Message 11 about Interstellar movie');
    msgRepo.add('c1', 'Message 12 about Interstellar movie');
    assert.equal(await service.shouldSummarize('c1'), true);

    const summary = await service.summarizeIfNeeded('c1');
    assert.ok(summary);
    assert.equal(summary.version, 1);
    assert.ok(summary.summary.includes('Interstellar'));
    assert.equal(summary.summarizedUntilMessageId, 'msg_12');

    // Nothing new since the summary: threshold not reached again.
    assert.equal(await service.shouldSummarize('c1'), false);
    assert.equal(await service.shouldSummarize(''), false);
  });

  test('uses booking summaries and carries the previous summary forward', async () => {
    const msgRepo = new FakeMessageRepo();
    const summaryRepo = new FakeSummaryRepo();
    msgRepo.add('c2', 'old'); // msg_1, already summarized
    await summaryRepo.upsertSummary('c2', 'Movies discussed: Dune.', 'msg_1');
    const service = new ConversationSummaryService({ summaryRepo, msgRepo });

    for (let i = 0; i < SUMMARY_THRESHOLD; i++) msgRepo.add('c2', 'ok');
    msgRepo.add('c2', 'booked', { movieTitle: 'Interstellar', showTime: '8pm', seats: ['G10', 'G11'] });

    const summary = await service.summarizeIfNeeded('c2');
    assert.ok(summary);
    assert.equal(summary.version, 2);
    assert.match(summary.summary, /Previous context: Movies discussed: Dune\./);
    assert.match(summary.summary, /Movies discussed: Interstellar\./);
    assert.match(summary.summary, /Showtimes considered: 8pm\./);
    assert.match(summary.summary, /Seats discussed: G10, G11\./);
  });
});
