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
  events: (await import('../src/modules/chat/agent-event.repository.js')).agentEventRepository,
  types: await import('../src/modules/chat/conversation.types.js'),
  messages: (await import('../src/modules/chat/message.repository.js')).messageRepository,
});

describe('agentEventRepository', () => {
  it('creates a tool:start event with defaults (pending status, startedAt = now, empty metadata)', async () => {
    const { events, types } = await load();
    const conversationId = await seedConversation();
    const event = await events.createEvent({ conversationId, type: types.AGENT_EVENT_TYPE.TOOL_START, toolName: 'search_upcoming_shows' });
    assert.equal(event.type, 'tool:start');
    assert.equal(event.status, 'pending');
    assert.equal(event.toolName, 'search_upcoming_shows');
    assert.deepEqual(event.metadata, {});
    assert.ok(event.startedAt instanceof Date);
    assert.equal(event.completedAt, null);
    assert.equal(event.durationMs, null);
  });

  it('persists metadata with input/output payloads, completion time and duration', async () => {
    const { events, types } = await load();
    const conversationId = await seedConversation();
    const completedAt = new Date();
    const event = await events.createEvent({
      conversationId,
      type: types.AGENT_EVENT_TYPE.TOOL_SUCCESS,
      toolName: 'list_movies',
      status: types.AGENT_EVENT_STATUS.SUCCESS,
      metadata: { output: { movies: [{ id: 'tt1' }] }, list: [1, 2, 3] },
      startedAt: null,
      completedAt,
      durationMs: 123.4,
    });
    assert.deepEqual(event.metadata, { output: { movies: [{ id: 'tt1' }] }, list: [1, 2, 3] });
    assert.equal(event.startedAt, null);
    assert.equal(event.completedAt?.getTime(), completedAt.getTime());
    assert.equal(event.durationMs, 123);
  });

  it('updateEvent applies only the provided fields', async () => {
    const { events, types } = await load();
    const conversationId = await seedConversation();
    const created = await events.createEvent({
      conversationId,
      type: types.AGENT_EVENT_TYPE.TOOL_START,
      toolName: 'x',
      status: 'running',
      metadata: { input: 1 },
    });
    const done = new Date();
    const updated = await events.updateEvent(created.id, { status: 'success', durationMs: 50, completedAt: done });
    assert.equal(updated?.status, 'success');
    assert.equal(updated?.durationMs, 50);
    assert.equal(updated?.completedAt?.getTime(), done.getTime());
    assert.deepEqual(updated?.metadata, { input: 1 }); // untouched
    assert.equal(updated?.toolName, 'x');

    assert.equal((await events.updateEvent(created.id, {}))?.id, created.id); // no-op update
    assert.equal(await events.updateEvent('11111111-1111-4111-8111-111111111111', { status: 'error' }), null);
    assert.equal(await events.updateEvent('bad', { status: 'error' }), null);
  });

  it('links to a message and survives its deletion (SET NULL)', async () => {
    const { events, messages } = await load();
    const conversationId = await seedConversation();
    const message = await messages.createMessage({ conversationId, role: 'assistant', content: 'x' });
    const event = await events.createEvent({ conversationId, type: 'agent:status', messageId: message.id, message: 'thinking' });
    assert.equal(event.messageId, message.id);
    await testDb.exec(`DELETE FROM messages WHERE id = '${message.id}'`);
    assert.equal((await events.findById(event.id))?.messageId, null);
  });

  it('findByConversation lists events chronologically and honours the limit', async () => {
    const { events } = await load();
    const conversationId = await seedConversation();
    const other = await seedConversation();
    for (const toolName of ['a', 'b', 'c']) {
      await events.createEvent({ conversationId, type: 'tool:start', toolName });
    }
    await events.createEvent({ conversationId: other, type: 'tool:start', toolName: 'z' });
    assert.deepEqual((await events.findByConversation(conversationId)).map((e) => e.toolName), ['a', 'b', 'c']);
    assert.deepEqual((await events.findByConversation(conversationId, 2)).map((e) => e.toolName), ['a', 'b']);
    assert.deepEqual(await events.findByConversation('bad'), []);
  });

  it('rejects malformed and unknown conversations', async () => {
    const { events } = await load();
    await assert.rejects(
      () => events.createEvent({ conversationId: 'bad', type: 'tool:start' }),
      (error: { statusCode?: number }) => error.statusCode === 400
    );
    await assert.rejects(
      () => events.createEvent({ conversationId: '11111111-1111-4111-8111-111111111111', type: 'tool:start' }),
      (error: { statusCode?: number }) => error.statusCode === 404
    );
    await recoverConnection();
  });
});
