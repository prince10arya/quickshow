import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(() => testDb.reset());
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const repo = async () => (await import('../src/modules/chat/message.repository.js')).messageRepository;

describe('messageRepository', () => {
  it('creates messages with widgets and booking summary (jsonb arrays round-trip)', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    const widgets = [{ type: 'movie_grid', movies: [{ id: 'tt1', title: 'A' }] }];
    const bookingSummary = { movieTitle: 'A', seats: ['A1', 'A2'], totalAmount: 500 };

    const created = await messages.createMessage({
      conversationId,
      role: 'assistant',
      content: 'Here you go',
      widgets,
      bookingSummary,
    });

    assert.equal(created.role, 'assistant');
    assert.equal(created.content, 'Here you go');
    assert.deepEqual(created.widgets, widgets);
    assert.deepEqual(created.bookingSummary, bookingSummary);
    assert.ok(created.createdAt instanceof Date);
    assert.equal(created.conversationId, conversationId);
  });

  it('defaults content to "", widgets to [] and bookingSummary to null', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    const created = await messages.createMessage({ conversationId, role: 'user' });
    assert.equal(created.content, '');
    assert.deepEqual(created.widgets, []);
    assert.equal(created.bookingSummary, null);
  });

  it('truncates content to 4000 chars instead of violating the CHECK', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    const created = await messages.createMessage({ conversationId, role: 'assistant', content: 'x'.repeat(5000) });
    assert.equal(created.content.length, 4000);
  });

  it('rejects malformed and unknown conversation ids', async () => {
    const messages = await repo();
    await assert.rejects(
      () => messages.createMessage({ conversationId: 'not-a-uuid', role: 'user', content: 'hi' }),
      (error: { statusCode?: number }) => error.statusCode === 400
    );
    await assert.rejects(
      () => messages.createMessage({ conversationId: '11111111-1111-4111-8111-111111111111', role: 'user', content: 'hi' }),
      (error: { statusCode?: number }) => error.statusCode === 404
    );
    await recoverConnection();
  });

  it('getRecentMessages returns the last N in chronological order', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    for (let i = 1; i <= 6; i += 1) {
      await messages.createMessage({ conversationId, role: i % 2 ? 'user' : 'assistant', content: `m${i}` });
    }
    const recent = await messages.getRecentMessages(conversationId, { limit: 4 });
    assert.deepEqual(recent.map((m) => m.content), ['m3', 'm4', 'm5', 'm6']);
    assert.deepEqual(await messages.getRecentMessages('bad-id'), []);
    assert.deepEqual(await messages.getRecentMessages(await seedConversation()), []);
  });

  it('keeps strict order for messages created inside one transaction', async () => {
    const messages = await repo();
    const { db } = await import('../src/config/db.js');
    const conversationId = await seedConversation();
    await db.transaction(async (tx) => {
      await messages.createMessage({ conversationId, role: 'user', content: 'first' }, tx);
      await messages.createMessage({ conversationId, role: 'assistant', content: 'second' }, tx);
    });
    assert.deepEqual((await messages.getRecentMessages(conversationId)).map((m) => m.content), ['first', 'second']);
  });

  it('maxTokens drops the oldest messages first (4 chars per token) but keeps at least one', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    for (const content of ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)]) {
      await messages.createMessage({ conversationId, role: 'user', content });
    }
    const trimmed = await messages.getRecentMessages(conversationId, { maxTokens: 20 }); // 80 chars
    assert.deepEqual(trimmed.map((m) => m.content[0]), ['b', 'c']);
    const atLeastOne = await messages.getRecentMessages(conversationId, { maxTokens: 1 });
    assert.deepEqual(atLeastOne.map((m) => m.content[0]), ['c']);
  });

  it('getMessagesAfter returns messages created after the reference message, oldest first', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    const created = [];
    for (let i = 1; i <= 5; i += 1) {
      created.push(await messages.createMessage({ conversationId, role: 'user', content: `m${i}` }));
    }
    const after2 = await messages.getMessagesAfter(conversationId, created[1]!.id, 50);
    assert.deepEqual(after2.map((m) => m.content), ['m3', 'm4', 'm5']);
    assert.deepEqual((await messages.getMessagesAfter(conversationId, null, 2)).map((m) => m.content), ['m1', 'm2']);
    // unknown reference id behaves like "from the beginning"
    assert.equal((await messages.getMessagesAfter(conversationId, '11111111-1111-4111-8111-111111111111')).length, 5);
  });

  it('countByConversation and findById', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    const other = await seedConversation();
    const created = await messages.createMessage({ conversationId, role: 'user', content: 'hi' });
    await messages.createMessage({ conversationId: other, role: 'user', content: 'other' });
    assert.equal(await messages.countByConversation(conversationId), 1);
    assert.equal(await messages.countByConversation('bad'), 0);
    assert.equal((await messages.findById(created.id))?.content, 'hi');
    assert.equal(await messages.findById('bad'), null);
  });

  it('cascades on conversation delete', async () => {
    const messages = await repo();
    const conversationId = await seedConversation();
    await messages.createMessage({ conversationId, role: 'user', content: 'hi' });
    await testDb.exec(`DELETE FROM conversations WHERE id = '${conversationId}'`);
    assert.equal(await messages.countByConversation(conversationId), 0);
  });
});
