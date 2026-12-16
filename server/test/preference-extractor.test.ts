import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation, seedUser } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await recoverConnection();
  await testDb.reset();
});
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const load = async () => ({
  extractor: new (await import('../src/modules/memory/memory.extractor.js')).MemoryExtractor(),
  MemoryExtractor: (await import('../src/modules/memory/memory.extractor.js')).MemoryExtractor,
  prefs: (await import('../src/modules/memory/user-preference.repository.js')).userPreferenceRepository,
  memories: (await import('../src/modules/memory/memory.repository.js')).memoryRepository,
  events: (await import('../src/modules/memory/preference-event.repository.js')).preferenceEventRepository,
  sessions: (await import('../src/modules/booking-sessions/booking-session.service.js')).bookingSessionService,
  db: (await import('../src/config/db.js')).db,
  sql: (await import('drizzle-orm')).sql,
});

const seedMessage = async (conversationId: string): Promise<string> => {
  const { db, sql } = await load();
  const result = await db.execute<{ id: string }>(
    sql`INSERT INTO messages (conversation_id, role, content) VALUES (${conversationId}::uuid, 'user', 'hi') RETURNING id`
  );
  return (result.rows[0] as { id: string }).id;
};

const shape = (rows: { key: string; value: unknown; polarity: string }[]) =>
  rows.map((p) => [p.key, p.value, p.polarity]).sort();

describe('MemoryExtractor: negation', () => {
  it('stores "I do not love horror" as a dislike, not as a preference for horror', async () => {
    const { extractor, prefs, memories } = await load();
    const userId = await seedUser();

    const stored = await extractor.extractAndPersist({ userId, text: 'I do not love horror movies' });
    assert.deepEqual(stored.map((p) => [p.key, p.value, p.polarity]), [['preferred_genre', 'horror', 'negative']]);
    assert.deepEqual(shape(await prefs.getUserPreferences(userId)), [['preferred_genre', 'horror', 'negative']]);
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content), ['User dislikes horror movies.']);
  });

  it('a later dislike replaces an earlier like, in preferences and in memories', async () => {
    const { extractor, prefs, memories } = await load();
    const userId = await seedUser();

    await extractor.extractAndPersist({ userId, text: 'I love horror' });
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content), ['User prefers horror movies.']);

    await extractor.extractAndPersist({ userId, text: "I don't like horror anymore" });
    assert.deepEqual(shape(await prefs.getUserPreferences(userId)), [['preferred_genre', 'horror', 'negative']]);
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content), ['User dislikes horror movies.']);
  });
});

describe('MemoryExtractor: changing a single-valued preference', () => {
  it('replaces the memory sentence of the old value, so memory never says both', async () => {
    const { extractor, memories, prefs } = await load();
    const userId = await seedUser();
    await extractor.extractAndPersist({ userId, text: 'I always prefer back-row seats' });
    await extractor.extractAndPersist({ userId, text: 'I changed my mind, I always prefer front-row seats' });
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content), ['User prefers front-row seats.']);
    assert.deepEqual(shape(await prefs.getUserPreferences(userId)), [['preferred_seat_position', 'front', 'positive']]);
  });

  it('keeps every genre sentence, since genres can be several', async () => {
    const { extractor, memories } = await load();
    const userId = await seedUser();
    await extractor.extractAndPersist({ userId, text: 'I love sci-fi' });
    await extractor.extractAndPersist({ userId, text: 'I love comedy' });
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content).sort(), ['User prefers comedy movies.', 'User prefers sci-fi movies.']);
  });
});

describe('MemoryExtractor: permanent versus temporary', () => {
  it('keeps a one-off request out of permanent memory', async () => {
    const { extractor, prefs, memories, events } = await load();
    const userId = await seedUser();

    const stored = await extractor.extractAndPersist({ userId, text: 'I would like imax tonight' });
    assert.deepEqual(stored, []);
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
    assert.deepEqual(await memories.findByUser(userId), []);

    const logged = await events.listByUser(userId);
    assert.deepEqual(logged.map((e) => [e.key, e.value, e.scope, e.evidenceSource, e.baseWeight]), [
      ['preferred_format', 'IMAX', 'session', 'temporary_preference', 0],
    ]);
  });

  it('splits "I usually prefer back-row seats, but today book front-row seats for my friend"', async () => {
    const { extractor, prefs, events, sessions } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const session = await sessions.getOrCreateSession(userId, conversationId);

    const stored = await extractor.extractAndPersist({
      userId,
      conversationId,
      text: 'I usually prefer back-row seats, but today book front-row seats for my friend.',
    });

    // Permanent memory holds only the standing preference.
    assert.deepEqual(stored.map((p) => [p.key, p.value]), [['preferred_seat_position', 'back']]);
    assert.deepEqual(shape(await prefs.getUserPreferences(userId)), [['preferred_seat_position', 'back', 'positive']]);

    // Working memory holds the override for this booking.
    const current = await sessions.getActiveSession(conversationId);
    assert.equal(current?.id, session.id);
    assert.deepEqual(
      current?.temporaryPreferences.map((p) => [p.key, p.value, p.polarity]),
      [['preferred_seat_position', 'front', 'positive']]
    );

    // Episodic memory has both, but only the permanent one carries weight.
    const logged = await events.listByUser(userId);
    assert.deepEqual(
      logged.map((e) => [e.value, e.scope, e.baseWeight, e.sessionId === session.id]).sort(),
      [
        ['back', 'permanent', 1, true],
        ['front', 'session', 0, true],
      ]
    );
  });

  it('does not store an ambiguous "I like evening shows"', async () => {
    const { extractor, prefs, events } = await load();
    const userId = await seedUser();
    assert.deepEqual(await extractor.extractAndPersist({ userId, text: 'I like evening shows' }), []);
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
    assert.deepEqual(await events.listByUser(userId), []);
  });

  it('skips temporary preferences quietly when the conversation has no active session', async () => {
    const { extractor, events } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    assert.deepEqual(await extractor.extractAndPersist({ userId, conversationId, text: 'book imax please' }), []);
    assert.equal((await events.listByUser(userId)).length, 1);
  });
});

describe('MemoryExtractor: idempotency and isolation', () => {
  it('a retried message does not add evidence twice', async () => {
    const { extractor, events, prefs } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const messageId = await seedMessage(conversationId);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await extractor.extractAndPersist({ userId, conversationId, messageId, text: 'I always prefer IMAX' });
    }
    assert.equal((await events.listByUser(userId)).length, 1);
    assert.equal((await prefs.getUserPreferences(userId)).length, 1);
  });

  it('the same text without a message id is also deduplicated within a conversation', async () => {
    const { extractor, events } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    await extractor.extractAndPersist({ userId, conversationId, text: 'I always prefer IMAX' });
    await extractor.extractAndPersist({ userId, conversationId, text: 'I always prefer IMAX' });
    assert.equal((await events.listByUser(userId)).length, 1);
  });

  it("never touches another user's preferences", async () => {
    const { extractor, prefs } = await load();
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    await extractor.extractAndPersist({ userId: userA, text: 'I always prefer IMAX' });
    await extractor.extractAndPersist({ userId: userB, text: 'I only watch in 4dx' });
    assert.deepEqual((await prefs.getUserPreferences(userA)).map((p) => p.value), ['IMAX']);
    assert.deepEqual((await prefs.getUserPreferences(userB)).map((p) => p.value), ['4DX']);
  });

  it('does nothing without a user (guests are not learned from)', async () => {
    const { extractor } = await load();
    assert.deepEqual(await extractor.extractAndPersist({ userId: '', text: 'I always prefer IMAX' }), []);
  });
});

describe('MemoryExtractor: bookkeeping failures never lose the preference', () => {
  it('still stores the preference when the event log and the session store fail', async () => {
    const { MemoryExtractor, prefs } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const boom = async (): Promise<never> => {
      throw new Error('boom');
    };
    const extractor = new MemoryExtractor({
      events: { record: boom },
      sessions: { getActiveSession: boom, recordTemporaryPreferences: boom },
    });

    const stored = await extractor.extractAndPersist({
      userId,
      conversationId,
      text: 'I always prefer IMAX, but today I want 3d for my friend',
    });
    assert.deepEqual(stored.map((p) => p.value), ['IMAX']);
    assert.deepEqual((await prefs.getUserPreferences(userId)).map((p) => p.value), ['IMAX']);
  });

  it('reports a failing temporary-preference write without throwing', async () => {
    const { MemoryExtractor, prefs } = await load();
    const userId = await seedUser();
    const extractor = new MemoryExtractor({
      events: { record: async () => ({ event: {} as never, created: true }) },
      sessions: {
        getActiveSession: async () => ({ id: '11111111-1111-4111-8111-111111111111' }),
        recordTemporaryPreferences: async () => {
          throw new Error('conflict');
        },
      },
    });
    const stored = await extractor.extractAndPersist({
      userId,
      conversationId: await seedConversation(userId),
      text: 'I always prefer IMAX, but today book 3d',
    });
    assert.equal(stored.length, 1);
    assert.equal((await prefs.getUserPreferences(userId)).length, 1);
  });
});

describe('MemoryExtractor: forgetting', () => {
  it('"forget about horror" deletes the saved preference and its memory, and leaves a zero-weight record', async () => {
    const { extractor, prefs, memories, events } = await load();
    const userId = await seedUser();
    await extractor.extractAndPersist({ userId, text: 'I love horror movies' });
    await extractor.extractAndPersist({ userId, text: 'I always prefer IMAX' });

    assert.deepEqual(await extractor.extractAndPersist({ userId, text: 'please forget about horror' }), []);

    assert.deepEqual(shape(await prefs.getUserPreferences(userId, { includeAll: true })), [['preferred_format', 'IMAX', 'positive']]);
    assert.deepEqual((await memories.findByUser(userId)).map((m) => m.content), ['User prefers IMAX format movies.']);
    const record = (await events.listByUser(userId)).find((e) => e.eventType === 'preference_corrected');
    assert.deepEqual([record?.key, record?.value, record?.baseWeight], ['preferred_genre', 'horror', 0]);
  });

  it('removes a dislike too, and forgetting something never saved is harmless', async () => {
    const { extractor, prefs } = await load();
    const userId = await seedUser();
    await extractor.extractAndPersist({ userId, text: "I don't like horror movies" });
    await extractor.extractAndPersist({ userId, text: 'forget about horror' });
    await extractor.extractAndPersist({ userId, text: 'forget about comedy' });
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
  });

  it('only touches the asking user', async () => {
    const { extractor, prefs } = await load();
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    await extractor.extractAndPersist({ userId: userB, text: 'I love horror movies' });
    await extractor.extractAndPersist({ userId: userA, text: 'forget about horror' });
    assert.equal((await prefs.getUserPreferences(userB)).length, 1);
  });

  it('is not triggered by a booking request', async () => {
    const { extractor, prefs } = await load();
    const userId = await seedUser();
    await extractor.extractAndPersist({ userId, text: 'I always prefer IMAX' });
    await extractor.extractAndPersist({ userId, text: 'forget it, book imax seats' });
    assert.equal((await prefs.getUserPreferences(userId)).length, 1);
  });
});

describe('MemoryExtractor: asking before remembering', () => {
  const setup = async () => {
    const ctx = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const session = await ctx.sessions.getOrCreateSession(userId, conversationId);
    const slots = async () => (await ctx.sessions.getActiveSession(conversationId))?.slots;
    return { ...ctx, userId, conversationId, session, slots };
  };

  it('keeps an ambiguous "I like" pending and saves nothing', async () => {
    const { extractor, prefs, userId, conversationId, slots } = await setup();
    await extractor.extractAndPersist({ userId, conversationId, text: 'I like evening shows' });
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
    assert.deepEqual((await slots())?.pendingPreference, { key: 'preferred_time', value: 'evening', polarity: 'positive' });
  });

  it('"yes, always" saves it for good and clears the question', async () => {
    const { extractor, prefs, events, userId, conversationId, slots } = await setup();
    await extractor.extractAndPersist({ userId, conversationId, text: 'I like evening shows' });
    const stored = await extractor.extractAndPersist({ userId, conversationId, text: 'yes, always' });
    assert.deepEqual(stored.map((p) => [p.key, p.value]), [['preferred_time', 'evening']]);
    assert.deepEqual(shape(await prefs.getUserPreferences(userId)), [['preferred_time', 'evening', 'positive']]);
    assert.equal((await slots())?.pendingPreference, undefined);
    assert.deepEqual((await events.listByUser(userId)).map((e) => [e.scope, e.evidenceSource]), [['permanent', 'explicit_permanent']]);
  });

  it('"just for today" keeps it in this booking only', async () => {
    const { extractor, prefs, sessions, userId, conversationId, slots } = await setup();
    await extractor.extractAndPersist({ userId, conversationId, text: 'I like evening shows' });
    assert.deepEqual(await extractor.extractAndPersist({ userId, conversationId, text: 'just for today' }), []);
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
    const current = await sessions.getActiveSession(conversationId);
    assert.deepEqual(current?.temporaryPreferences.map((p) => [p.key, p.value]), [['preferred_time', 'evening']]);
    assert.equal((await slots())?.pendingPreference, undefined);
  });

  it('an unrelated reply leaves the question pending, and a bare "yes" with nothing pending saves nothing', async () => {
    const { extractor, prefs, userId, conversationId, slots } = await setup();
    await extractor.extractAndPersist({ userId, conversationId, text: 'I like evening shows' });
    await extractor.extractAndPersist({ userId, conversationId, text: 'show me what is playing' });
    assert.ok((await slots())?.pendingPreference);

    const other = await seedConversation(userId);
    await load().then(({ sessions }) => sessions.getOrCreateSession(userId, other));
    assert.deepEqual(await extractor.extractAndPersist({ userId, conversationId: other, text: 'yes' }), []);
    assert.deepEqual(await prefs.getUserPreferences(userId, { includeAll: true }), []);
  });
});
