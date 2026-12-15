import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { seedUser } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

const testDb: TestDb = await startTestDb();
const { default: express } = await import('express');
const { default: cookieParser } = await import('cookie-parser');
const { ChatService } = await import('../src/modules/chat/chat.service.js');
const { createChatController } = await import('../src/modules/chat/chat.controller.js');
const { createChatRouter } = await import('../src/modules/chat/chat.routes.js');
const { globalErrorHandler } = await import('../src/middlewares/error.middleware.js');
const { sessionsService } = await import('../src/modules/auth/sessions.service.js');
const { chatConversationService } = await import('../src/modules/chat/chat-conversation.service.js');
const { bookingSessionService } = await import('../src/modules/booking-sessions/booking-session.service.js');
const { contextBuilder } = await import('../src/modules/context/context.builder.js');
const { reserveBudget, settleBudget, currentMonthKey } = await import('../src/modules/chat/budget/budget.service.js');
const { aiUsageRepository } = await import('../src/modules/chat/budget/ai-usage.repository.js');
const { CHAT_CONFIG } = await import('../src/modules/chat/chat.config.js');

type AgentRunInput = import('../src/modules/chat/chat.types.js').AgentRunInput;
type AgentRunResult = import('../src/modules/chat/chat.types.js').AgentRunResult;

let runner: (input: AgentRunInput) => Promise<AgentRunResult>;
const defaultRunner = async (input: AgentRunInput): Promise<AgentRunResult> => {
  const widget = { type: 'movie_grid' as const, genre: null, movies: [{ id: 'tt1', title: 'Dune' }] };
  input.onEvent({ type: 'tool_start', tool: 'list_all_movies', toolName: 'list_all_movies', input: {}, timestamp: 1 });
  input.onEvent({ type: 'tool_end', tool: 'list_all_movies', toolName: 'list_all_movies', output: {}, durationMs: 3, widget });
  input.onEvent({ type: 'ui', widget });
  input.onEvent({ type: 'token', token: 'Pick ' });
  input.onEvent({ type: 'token', token: 'one!' });
  return { message: 'Pick one!', bookingSummary: null, generativeWidgets: [widget], bookingState: input.context?.bookingState ?? null };
};

const service = new ChatService({
  conversations: chatConversationService,
  bookingSessions: bookingSessionService,
  contextBuilder,
  runAgent: (input) => runner(input),
  memoryExtractor: { extractAndPersist: async () => [] },
  summaries: { summarizeIfNeeded: async () => null },
  budget: { reserve: reserveBudget, settle: settleBudget },
});

let server: Server;
let base = '';
let userId = '';
let auth: Record<string, string> = {};
const json = { 'Content-Type': 'application/json' };

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/chat', createChatRouter(createChatController(service)));
  app.use(globalErrorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
beforeEach(async () => {
  await testDb.reset();
  runner = defaultRunner;
  userId = await seedUser();
  auth = { ...json, Cookie: `qs_session=${(await sessionsService.create(userId)).token}` };
});
after(async () => {
  server.close();
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const post = (path: string, body: unknown, headers: Record<string, string> = json) =>
  fetch(`${base}/api/chat${path}`, { method: 'POST', headers, body: JSON.stringify(body) });

/** Splits an SSE body into its `data:` payloads (parsed JSON, or the raw `[DONE]`). */
const sseData = async (response: Response): Promise<Array<Record<string, unknown> | '[DONE]'>> => {
  const text = await response.text();
  return text
    .split('\n\n')
    .filter((frame) => frame.startsWith('data: '))
    .map((frame) => frame.slice('data: '.length))
    .map((payload) => (payload === '[DONE]' ? '[DONE]' : (JSON.parse(payload) as Record<string, unknown>)));
};

describe('POST /api/chat/stream', () => {
  it('streams agent events, then done with the full result, then [DONE]', async () => {
    const response = await post('/stream', { message: '  what is playing?  ' }, auth);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(response.headers.get('cache-control'), 'no-cache, no-transform');

    const frames = await sseData(response);
    assert.deepEqual(frames.slice(0, 5).map((frame) => (frame === '[DONE]' ? frame : frame.type)), [
      'tool_start',
      'tool_end',
      'ui',
      'token',
      'token',
    ]);
    assert.equal(frames.at(-1), '[DONE]');
    const done = frames.at(-2) as Record<string, unknown>;
    assert.deepEqual(Object.keys(done).sort(), [
      'bookingState',
      'bookingSummary',
      'conversationId',
      'generativeWidgets',
      'message',
      'type',
    ]);
    assert.equal(done.type, 'done');
    assert.equal(done.message, 'Pick one!');
    assert.equal(done.bookingSummary, null);
    assert.deepEqual(done.generativeWidgets, [{ type: 'movie_grid', genre: null, movies: [{ id: 'tt1', title: 'Dune' }] }]);
    const bookingState = done.bookingState as Record<string, unknown>;
    assert.equal(bookingState.status, 'browsing');
    assert.equal(bookingState._id, bookingState.id);
    assert.equal(bookingState.conversationId, done.conversationId);

    const stored = await (await import('../src/modules/chat/message.repository.js')).messageRepository.getRecentMessages(
      done.conversationId as string
    );
    assert.deepEqual(stored.map((m) => [m.role, m.content]), [
      ['user', 'what is playing?'],
      ['assistant', 'Pick one!'],
    ]);
  });

  it('works for guests (no token) and accepts an empty / null conversation id', async () => {
    for (const conversationId of [undefined, '', null]) {
      const response = await post('/stream', { message: 'hi', conversationId });
      assert.equal(response.status, 200);
      const frames = await sseData(response);
      assert.equal((frames.at(-2) as Record<string, unknown>).type, 'done');
    }
  });

  it('reports failures as an SSE error event followed by [DONE] (budget exhausted -> BUDGET_EXCEEDED)', async () => {
    await aiUsageRepository.tryReserve(currentMonthKey(), CHAT_CONFIG.MONTHLY_BUDGET_USD, CHAT_CONFIG.MONTHLY_BUDGET_USD);
    const response = await post('/stream', { message: 'hi' }, auth);
    assert.equal(response.status, 200);
    const frames = await sseData(response);
    assert.deepEqual(frames, [
      { type: 'error', code: 'BUDGET_EXCEEDED', message: 'The assistant has reached its monthly usage limit.' },
      '[DONE]',
    ]);
  });

  it('keeps labelled agent errors, hides internal ones', async () => {
    runner = async () => {
      throw Object.assign(new Error('The booking assistant is not configured (missing NVIDIA_API_KEY).'), {
        code: 'ASSISTANT_UNAVAILABLE',
      });
    };
    const labelled = await sseData(await post('/stream', { message: 'hi' }));
    assert.deepEqual(labelled[0], {
      type: 'error',
      code: 'ASSISTANT_UNAVAILABLE',
      message: 'The booking assistant is not configured (missing NVIDIA_API_KEY).',
    });

    runner = async () => {
      throw Object.assign(new Error('Failed query: insert into messages ... params: secret'), { code: '23505' });
    };
    const internal = await sseData(await post('/stream', { message: 'hi' }));
    assert.deepEqual(internal, [
      { type: 'error', code: 'CHAT_STREAM_ERROR', message: 'The assistant encountered an issue processing your request.' },
      '[DONE]',
    ]);
  });

  it('validates the body before opening the stream (400 JSON)', async () => {
    const bad: unknown[] = [
      {},
      { message: '' },
      { message: '   ' },
      { message: 'x'.repeat(1001) },
      { message: 5 },
      { message: 'hi', conversationId: 'not-a-uuid' },
      { message: 'hi', conversationId: '507f1f77bcf86cd799439011' },
      { message: 'hi', guestHistory: Array.from({ length: 21 }, () => ({ role: 'user', content: 'x' })) },
      { message: 'hi', guestHistory: [{ role: 'system', content: 'x' }] },
      { message: 'hi', guestHistory: [{ role: 'user', content: 'x'.repeat(2001) }] },
      { message: 'hi', guestHistory: 'nope' },
    ];
    for (const body of bad) {
      const response = await post('/stream', body);
      assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
      assert.equal(response.headers.get('content-type')?.startsWith('application/json'), true);
      const payload = (await response.json()) as { success: boolean; message: string };
      assert.equal(payload.success, false);
      assert.equal(payload.message, 'Validation failed');
    }
    // boundaries are fine
    const ok = await post('/stream', {
      message: 'x'.repeat(1000),
      guestHistory: Array.from({ length: 20 }, () => ({ role: 'assistant', content: 'y'.repeat(2000) })),
    });
    assert.equal(ok.status, 200);
    await ok.text();
  });

  it('treats a stale or unknown session cookie exactly like a guest (browsers resend expired cookies)', async () => {
    const guest = await post('/stream', { message: 'hi' }, json);
    const stale = await post('/stream', { message: 'hi' }, { ...json, Cookie: 'qs_session=nope' });
    assert.equal(stale.status, guest.status);
    await guest.text();
    await stale.text();
  });
});

describe('POST /api/chat/messages', () => {
  it('returns the legacy JSON response', async () => {
    const response = await post('/messages', { message: 'hi' }, auth);
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.success, true);
    assert.equal(body.message, 'Pick one!');
    assert.equal(body.status, 'collecting');
    assert.equal(body.bookingSummary, null);
    assert.equal(Array.isArray(body.generativeWidgets), true);
    assert.match(body.conversationId as string, /^[0-9a-f-]{36}$/);
  });

  it('maps failures to HTTP errors with { success, message, code }', async () => {
    await aiUsageRepository.tryReserve(currentMonthKey(), CHAT_CONFIG.MONTHLY_BUDGET_USD, CHAT_CONFIG.MONTHLY_BUDGET_USD);
    const budget = await post('/messages', { message: 'hi' }, auth);
    assert.equal(budget.status, 429);
    assert.deepEqual(await budget.json(), {
      success: false,
      message: 'The assistant has reached its monthly usage limit.',
      code: 'BUDGET_EXCEEDED',
    });

    await testDb.reset();
    userId = await seedUser();
    auth = { ...json, Cookie: `qs_session=${(await sessionsService.create(userId)).token}` };
    runner = async () => {
      throw new Error('socket hang up');
    };
    const upstream = await post('/messages', { message: 'hi' }, auth);
    assert.equal(upstream.status, 502);
    // The provider's raw error text stays in the server log.
    assert.deepEqual(await upstream.json(), {
      success: false,
      message: 'The assistant failed to respond. Please try again.',
      code: 'ASSISTANT_UPSTREAM_ERROR',
    });
  });

  it('validates like the stream endpoint', async () => {
    assert.equal((await post('/messages', { message: '' })).status, 400);
  });
});

describe('GET /api/chat/conversation and POST /api/chat/new', () => {
  it('returns null when there is no conversation, then the stored conversation', async () => {
    const empty = await fetch(`${base}/api/chat/conversation`, { headers: auth });
    assert.deepEqual(await empty.json(), { success: true, conversation: null });

    await (await post('/stream', { message: 'hello' }, auth)).text();

    const response = await fetch(`${base}/api/chat/conversation`, { headers: auth });
    const body = (await response.json()) as { success: boolean; conversation: Record<string, any> };
    assert.equal(body.success, true);
    assert.equal(body.conversation.user, userId);
    assert.equal(body.conversation.isActive, true);
    assert.deepEqual(body.conversation.messages.map((m: { role: string; content: string }) => [m.role, m.content]), [
      ['user', 'hello'],
      ['assistant', 'Pick one!'],
    ]);
    assert.equal(body.conversation.messages[1].widgets[0].type, 'movie_grid');
    assert.equal(body.conversation.draft, null);

    // an explicit id works, and a malformed id falls back to the latest active conversation instead of failing
    const byId = await fetch(`${base}/api/chat/conversation?conversationId=${body.conversation._id}`, { headers: auth });
    assert.equal(((await byId.json()) as { conversation: { _id: string } }).conversation._id, body.conversation._id);
    const malformed = await fetch(`${base}/api/chat/conversation?conversationId=garbage`, { headers: auth });
    assert.equal(malformed.status, 200);
    assert.equal(((await malformed.json()) as { conversation: { _id: string } }).conversation._id, body.conversation._id);

    // guests have no "latest" conversation
    const guest = await fetch(`${base}/api/chat/conversation`);
    assert.deepEqual(await guest.json(), { success: true, conversation: null });
  });

  it('POST /new returns a new conversation id for users and guests', async () => {
    const first = (await (await post('/new', {}, auth)).json()) as { success: boolean; conversationId: string };
    assert.equal(first.success, true);
    assert.match(first.conversationId, /^[0-9a-f-]{36}$/);
    const second = (await (await post('/new', {}, auth)).json()) as { conversationId: string };
    assert.notEqual(second.conversationId, first.conversationId);
    const guest = (await (await post('/new', {})).json()) as { conversationId: string };
    assert.match(guest.conversationId, /^[0-9a-f-]{36}$/);
  });
});
