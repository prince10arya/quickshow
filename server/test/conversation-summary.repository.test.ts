import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation, seedUser } from './helpers/chat-fixtures.js';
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

const load = async () => ({
  summaries: (await import('../src/modules/chat/conversation-summary.repository.js')).conversationSummaryRepository,
  messages: (await import('../src/modules/chat/message.repository.js')).messageRepository,
});

describe('conversationSummaryRepository', () => {
  it('returns null when there is no summary', async () => {
    const { summaries } = await load();
    assert.equal(await summaries.getSummary(await seedConversation()), null);
    assert.equal(await summaries.getSummary('bad-id'), null);
  });

  it('upsert inserts at version 1 then replaces and increments the version', async () => {
    const { summaries, messages } = await load();
    const conversationId = await seedConversation();
    const m1 = await messages.createMessage({ conversationId, role: 'user', content: 'one' });
    const m2 = await messages.createMessage({ conversationId, role: 'user', content: 'two' });

    const first = await summaries.upsertSummary(conversationId, 'first summary', m1.id);
    assert.equal(first.version, 1);
    assert.equal(first.summary, 'first summary');
    assert.equal(first.summarizedUntilMessageId, m1.id);

    const second = await summaries.upsertSummary(conversationId, 'second summary', m2.id);
    assert.equal(second.version, 2);
    assert.equal(second.id, first.id);
    assert.equal(second.summarizedUntilMessageId, m2.id);
    assert.ok(second.updatedAt.getTime() >= first.updatedAt.getTime());

    const read = await summaries.getSummary(conversationId);
    assert.equal(read?.summary, 'second summary');
    assert.equal(read?.version, 2);
  });

  it('truncates to 2000 chars and stores an unknown/absent summarizedUntil id as null', async () => {
    const { summaries } = await load();
    const conversationId = await seedConversation();
    const stored = await summaries.upsertSummary(conversationId, 's'.repeat(3000), '11111111-1111-4111-8111-111111111111');
    assert.equal(stored.summary.length, 2000);
    assert.equal(stored.summarizedUntilMessageId, null);
    assert.equal((await summaries.upsertSummary(conversationId, 'x')).summarizedUntilMessageId, null);
  });

  it('rejects malformed and unknown conversations', async () => {
    const { summaries } = await load();
    await assert.rejects(
      () => summaries.upsertSummary('bad', 'x', null),
      (error: { statusCode?: number }) => error.statusCode === 400
    );
    await assert.rejects(
      () => summaries.upsertSummary('11111111-1111-4111-8111-111111111111', 'x', null),
      (error: { statusCode?: number }) => error.statusCode === 404
    );
    await recoverConnection();
  });

  it('keeps the summary but nulls the pointer when the referenced message is deleted', async () => {
    const { summaries, messages } = await load();
    const conversationId = await seedConversation();
    const message = await messages.createMessage({ conversationId, role: 'user', content: 'one' });
    await summaries.upsertSummary(conversationId, 'sum', message.id);
    await testDb.exec(`DELETE FROM messages WHERE id = '${message.id}'`);
    const read = await summaries.getSummary(conversationId);
    assert.equal(read?.summary, 'sum');
    assert.equal(read?.summarizedUntilMessageId, null);
  });
});
