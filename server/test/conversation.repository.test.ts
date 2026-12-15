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
  conversations: (await import('../src/modules/chat/conversation.repository.js')).conversationRepository,
  service: (await import('../src/modules/chat/chat-conversation.service.js')).chatConversationService,
  cleanHistory: (await import('../src/modules/chat/chat-conversation.service.js')).cleanHistory,
  messages: (await import('../src/modules/chat/message.repository.js')).messageRepository,
  mappers: await import('../src/modules/chat/conversation.mappers.js'),
});

describe('conversationRepository', () => {
  it('creates guest and user conversations (active by default, no draft)', async () => {
    const { conversations } = await load();
    const userId = await seedUser();
    const guest = await conversations.create({ userId: null });
    const owned = await conversations.create({ userId });
    assert.equal(guest.userId, null);
    assert.equal(owned.userId, userId);
    assert.equal(owned.isActive, true);
    assert.equal(owned.draft, null);
    assert.ok(owned.createdAt instanceof Date);
    assert.equal((await conversations.findById(owned.id))?.id, owned.id);
    assert.equal(await conversations.findById('nope'), null);
  });

  it('findActiveById is owner scoped: users see their own, guests only guest conversations', async () => {
    const { conversations } = await load();
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    const convA = await conversations.create({ userId: userA });
    const guestConv = await conversations.create({ userId: null });

    assert.equal((await conversations.findActiveById(convA.id, userA))?.id, convA.id);
    assert.equal(await conversations.findActiveById(convA.id, userB), null);
    assert.equal(await conversations.findActiveById(convA.id, null), null);
    assert.equal((await conversations.findActiveById(guestConv.id, null))?.id, guestConv.id);
    assert.equal(await conversations.findActiveById(guestConv.id, userA), null);
  });

  it('findLatestActiveByUser picks the most recently updated active conversation', async () => {
    const { conversations } = await load();
    const userId = await seedUser();
    const older = await conversations.create({ userId });
    const newer = await conversations.create({ userId });
    await conversations.create({ userId, isActive: false });
    await conversations.setDraft(older.id, { movieTitle: 'X' }); // bumps updated_at
    assert.equal((await conversations.findLatestActiveByUser(userId))?.id, older.id);
    await conversations.setDraft(newer.id, null);
    assert.equal((await conversations.findLatestActiveByUser(userId))?.id, newer.id);
  });

  it('deactivateAllForUser only touches that user and reports the count', async () => {
    const { conversations } = await load();
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    await conversations.create({ userId: userA });
    await conversations.create({ userId: userA });
    const other = await conversations.create({ userId: userB });
    assert.equal(await conversations.deactivateAllForUser(userA), 2);
    assert.equal(await conversations.findLatestActiveByUser(userA), null);
    assert.equal((await conversations.findLatestActiveByUser(userB))?.id, other.id);
    assert.equal(await conversations.deactivateAllForUser(userA), 0);
  });

  it('setDraft stores and clears the booking draft json', async () => {
    const { conversations } = await load();
    const conv = await conversations.create({});
    const updated = await conversations.setDraft(conv.id, { movieTitle: 'Interstellar', seats: ['A1'] });
    assert.deepEqual(updated?.draft, { movieTitle: 'Interstellar', seats: ['A1'] });
    assert.equal((await conversations.setDraft(conv.id, null))?.draft, null);
    assert.equal(await conversations.setDraft('nope', null), null);
  });

  it('findForLookup: explicit id wins, else latest active for signed-in users, guests get null', async () => {
    const { conversations } = await load();
    const userId = await seedUser();
    const first = await conversations.create({ userId });
    const second = await conversations.create({ userId });
    await conversations.setDraft(second.id, null);
    assert.equal((await conversations.findForLookup({ userId, conversationId: first.id }))?.id, first.id);
    assert.equal((await conversations.findForLookup({ userId }))?.id, second.id);
    assert.equal((await conversations.findForLookup({ userId, conversationId: 'garbage' }))?.id, second.id);
    assert.equal(await conversations.findForLookup({ userId: null }), null);
  });

  it('deleting a user keeps the conversation as a guest one (ON DELETE SET NULL)', async () => {
    const { conversations } = await load();
    const userId = await seedUser();
    const conv = await conversations.create({ userId });
    await testDb.exec(`DELETE FROM users WHERE id = '${userId}'`);
    assert.equal((await conversations.findById(conv.id))?.userId, null);
  });
});

describe('chatConversationService', () => {
  it('startTurn creates a conversation, returns history BEFORE the new message and persists the user message', async () => {
    const { service, messages } = await load();
    const userId = await seedUser();

    const first = await service.startTurn({ userId, message: 'hello' });
    assert.deepEqual(first.history, []);
    assert.equal(first.userMessage.role, 'user');
    assert.equal(first.userMessage.content, 'hello');
    assert.equal(first.conversation.userId, userId);

    await service.completeTurn({ conversationId: first.conversation.id, content: 'hi there' });

    const second = await service.startTurn({ userId, message: 'book me a movie' });
    assert.equal(second.conversation.id, first.conversation.id); // latest active reused
    assert.deepEqual(second.history, [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi there' },
    ]);
    assert.equal(await messages.countByConversation(first.conversation.id), 3);
  });

  it('startTurn with an unknown/foreign conversation id creates a new conversation (guest)', async () => {
    const { service } = await load();
    const userId = await seedUser();
    const owned = await seedConversation(userId);
    const guestTurn = await service.startTurn({ userId: null, conversationId: owned, message: 'hi' });
    assert.notEqual(guestTurn.conversation.id, owned);
    assert.equal(guestTurn.conversation.userId, null);

    const again = await service.startTurn({ userId: null, conversationId: guestTurn.conversation.id, message: 'again' });
    assert.equal(again.conversation.id, guestTurn.conversation.id);
    assert.equal(again.history.length, 1);
  });

  it('completeTurn persists widgets + bookingSummary and sets the draft (null clears it)', async () => {
    const { service, conversations, messages } = await load();
    const { conversation } = await service.startTurn({ userId: null, message: 'book' });
    const summary = { movieTitle: 'Interstellar', seats: ['A1', 'A2'], totalAmount: 500 };
    const widgets = [{ type: 'booking_summary', bookingSummary: summary }];

    const assistant = await service.completeTurn({
      conversationId: conversation.id,
      content: 'Please review',
      widgets,
      bookingSummary: summary,
    });
    assert.deepEqual(assistant.widgets, widgets);
    assert.deepEqual(assistant.bookingSummary, summary);
    assert.deepEqual((await conversations.findById(conversation.id))?.draft, summary);

    await service.completeTurn({ conversationId: conversation.id, content: 'ok' });
    assert.equal((await conversations.findById(conversation.id))?.draft, null);
    assert.equal(await messages.countByConversation(conversation.id), 3);
  });

  it('completeTurn is atomic: a failing message insert leaves the draft untouched', async () => {
    const { service, conversations } = await load();
    const conv = await conversations.create({});
    await conversations.setDraft(conv.id, { keep: true });
    await assert.rejects(() =>
      service.completeTurn({ conversationId: '11111111-1111-4111-8111-111111111111', content: 'x', bookingSummary: { a: 1 } })
    );
    await recoverConnection();
    assert.deepEqual((await conversations.findById(conv.id))?.draft, { keep: true });
  });

  it('startNewConversation deactivates previous active conversations of the user', async () => {
    const { service, conversations } = await load();
    const userId = await seedUser();
    const old = await conversations.create({ userId });
    const fresh = await service.startNewConversation(userId);
    assert.notEqual(fresh.id, old.id);
    assert.equal((await conversations.findById(old.id))?.isActive, false);
    assert.equal((await conversations.findLatestActiveByUser(userId))?.id, fresh.id);

    // guests: nothing to deactivate, a new guest conversation is created each time
    const guest1 = await service.startNewConversation(null);
    const guest2 = await service.startNewConversation(null);
    assert.equal(guest1.userId, null);
    assert.notEqual(guest1.id, guest2.id);
    assert.equal((await conversations.findById(guest1.id))?.isActive, true);
  });

  it('getConversationView returns the last 14 messages in order and maps to the legacy API shape', async () => {
    const { service, messages, mappers } = await load();
    const userId = await seedUser();
    const conv = await service.resolveConversation({ userId });
    for (let i = 1; i <= 16; i += 1) {
      await messages.createMessage({ conversationId: conv.id, role: i % 2 ? 'user' : 'assistant', content: `m${i}` });
    }
    await service.completeTurn({
      conversationId: conv.id,
      content: 'final',
      widgets: [{ type: 'showtimes', shows: [{ id: 's1' }] }],
      bookingSummary: { movieTitle: 'A' },
    });

    const view = await service.getConversationView({ userId, conversationId: conv.id });
    assert.ok(view);
    assert.equal(view.messages.length, 14);
    assert.equal(view.messages.at(-1)?.content, 'final');
    assert.equal(view.messages[0]?.content, 'm4');

    const legacy = mappers.viewToLegacyConversation(view);
    assert.equal(legacy._id, conv.id);
    assert.equal(legacy.user, userId);
    assert.equal(legacy.isActive, true);
    assert.deepEqual(legacy.draft, { movieTitle: 'A' });
    assert.equal(typeof legacy.createdAt, 'string');
    const last = legacy.messages.at(-1);
    assert.deepEqual(Object.keys(last ?? {}).sort(), ['_id', 'bookingSummary', 'content', 'createdAt', 'role', 'updatedAt', 'widgets']);
    assert.equal(last?.role, 'assistant');
    assert.deepEqual(last?.widgets, [{ type: 'showtimes', shows: [{ id: 's1' }] }]);
    assert.equal(typeof last?._id, 'string');
    // JSON round trip keeps the wire shape
    assert.equal(JSON.parse(JSON.stringify({ success: true, conversation: legacy })).conversation._id, conv.id);
  });

  it('getConversationView is null for unknown, foreign or inactive conversations', async () => {
    const { service, conversations } = await load();
    const userId = await seedUser();
    const other = await seedUser('other');
    const conv = await conversations.create({ userId });
    assert.equal(await service.getConversationView({ userId: null }), null);
    assert.equal(await service.getConversationView({ userId: other, conversationId: conv.id }), null);
    await conversations.deactivateAllForUser(userId);
    assert.equal(await service.getConversationView({ userId, conversationId: conv.id }), null);
  });

  it('cleanHistory keeps valid role/content pairs, last 14, stripped to {role, content}', async () => {
    const { cleanHistory } = await load();
    assert.deepEqual(cleanHistory('nope'), []);
    const raw = [
      { role: 'user', content: 'a', extra: 1 },
      { role: 'system', content: 'b' },
      { role: 'assistant', content: 42 },
      null,
      { role: 'assistant', content: 'c' },
    ];
    assert.deepEqual(cleanHistory(raw), [
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'c' },
    ]);
    const many = Array.from({ length: 20 }, (_, i) => ({ role: 'user', content: `${i}` }));
    assert.equal(cleanHistory(many).length, 14);
    assert.equal(cleanHistory(many)[0]?.content, '6');
  });
});
