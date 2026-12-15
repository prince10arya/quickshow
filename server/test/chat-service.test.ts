import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { seedUser } from './helpers/chat-fixtures.js';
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

type AgentRunInput = import('../src/modules/chat/chat.types.js').AgentRunInput;
type AgentRunResult = import('../src/modules/chat/chat.types.js').AgentRunResult;
type UsageMessage = import('../src/modules/chat/budget/budget.service.js').UsageMessage;

const load = async () => {
  const { ChatService, DEFAULT_ASSISTANT_REPLY } = await import('../src/modules/chat/chat.service.js');
  const { chatConversationService } = await import('../src/modules/chat/chat-conversation.service.js');
  const { bookingSessionService } = await import('../src/modules/booking-sessions/booking-session.service.js');
  const { contextBuilder } = await import('../src/modules/context/context.builder.js');
  const { memoryExtractor, MemoryExtractor } = await import('../src/modules/memory/memory.extractor.js');
  const { reserveBudget, settleBudget, currentMonthKey, calculateCostUsd } = await import(
    '../src/modules/chat/budget/budget.service.js'
  );
  const { aiUsageRepository } = await import('../src/modules/chat/budget/ai-usage.repository.js');
  const { conversationSummaryService } = await import('../src/modules/chat/chat.composition.js');
  const { messageRepository } = await import('../src/modules/chat/message.repository.js');
  const { conversationRepository } = await import('../src/modules/chat/conversation.repository.js');
  const { userPreferenceRepository } = await import('../src/modules/memory/user-preference.repository.js');
  const { CHAT_CONFIG } = await import('../src/modules/chat/chat.config.js');
  const { ApiError } = await import('../src/utils/api-error.js');
  return {
    ChatService,
    DEFAULT_ASSISTANT_REPLY,
    chatConversationService,
    bookingSessionService,
    contextBuilder,
    memoryExtractor,
    MemoryExtractor,
    reserveBudget,
    settleBudget,
    currentMonthKey,
    calculateCostUsd,
    aiUsageRepository,
    conversationSummaryService,
    messageRepository,
    conversationRepository,
    userPreferenceRepository,
    CHAT_CONFIG,
    ApiError,
  };
};

const reply = (overrides: Partial<AgentRunResult> = {}): AgentRunResult => ({
  message: 'Here is what I found.',
  bookingSummary: null,
  generativeWidgets: [],
  bookingState: null,
  ...overrides,
});

/** A fake agent runner: records its inputs, optionally emits events, reports usage and returns a canned result. */
const fakeRunner = (
  result: AgentRunResult | ((input: AgentRunInput) => AgentRunResult | Promise<AgentRunResult>),
  usage: UsageMessage[] = []
) => {
  const calls: AgentRunInput[] = [];
  const runAgent = async (input: AgentRunInput): Promise<AgentRunResult> => {
    calls.push(input);
    input.onEvent({ type: 'token', token: 'Here' });
    input.onUsage?.(usage);
    const outcome = typeof result === 'function' ? await result(input) : result;
    return { ...outcome, bookingState: outcome.bookingState ?? input.context?.bookingState ?? null };
  };
  return { runAgent, calls };
};

const buildService = async (
  runAgent: (input: AgentRunInput) => Promise<AgentRunResult>,
  overrides: Record<string, unknown> = {}
) => {
  const m = await load();
  const budgetCalls: Array<{ month: string | null; messages: readonly UsageMessage[] }> = [];
  const extractions: Array<Record<string, unknown>> = [];
  const summarized: string[] = [];
  const service = new m.ChatService({
    conversations: m.chatConversationService,
    bookingSessions: m.bookingSessionService,
    contextBuilder: m.contextBuilder,
    runAgent,
    memoryExtractor: {
      extractAndPersist: async (params) => {
        extractions.push({ ...params });
        return [];
      },
    },
    summaries: {
      summarizeIfNeeded: async (conversationId) => {
        summarized.push(conversationId);
        return null;
      },
    },
    budget: {
      reserve: m.reserveBudget,
      settle: async (month, messages) => {
        budgetCalls.push({ month, messages });
        await m.settleBudget(month, messages);
      },
    },
    ...overrides,
  });
  return { m, service, budgetCalls, extractions, summarized };
};

describe('ChatService.streamTurn', () => {
  it('persists user then assistant messages in order, saves the draft and forwards agent events', async () => {
    const userId = await seedUser();
    const bookingSummary = { movieTitle: 'Interstellar', seats: ['A1'] };
    const widgets = [{ type: 'booking_summary', bookingSummary }];
    const { runAgent, calls } = fakeRunner(reply({ bookingSummary, generativeWidgets: [{ type: 'booking_summary', bookingSummary }] }));
    const { m, service } = await buildService(runAgent);

    const events: unknown[] = [];
    const result = await service.streamTurn({ userId, message: 'book it' }, (event) => events.push(event));

    assert.deepEqual(events, [{ type: 'token', token: 'Here' }]);
    assert.match(result.conversationId, /^[0-9a-f-]{36}$/);
    assert.equal(result.message, 'Here is what I found.');
    assert.deepEqual(result.bookingSummary, bookingSummary);
    assert.deepEqual(result.generativeWidgets, widgets);
    assert.equal(result.bookingState?._id, result.bookingState?.id, 'legacy _id alias is present');
    assert.equal(result.bookingState?.conversationId, result.conversationId);
    assert.equal(calls[0]?.history.length, 0);
    assert.equal(calls[0]?.context?.bookingState?.conversationId, result.conversationId);

    const stored = await m.messageRepository.getRecentMessages(result.conversationId);
    assert.deepEqual(stored.map((msg) => [msg.role, msg.content]), [
      ['user', 'book it'],
      ['assistant', 'Here is what I found.'],
    ]);
    assert.deepEqual(stored[1]?.widgets, widgets);
    assert.deepEqual(stored[1]?.bookingSummary, bookingSummary);
    assert.equal((await m.conversationRepository.findById(result.conversationId))?.userId, userId);
    assert.deepEqual((await m.conversationRepository.findById(result.conversationId))?.draft, bookingSummary);
  });

  it('continues the same conversation: the second turn sees the first as history and clears the draft', async () => {
    const userId = await seedUser();
    const bookingSummary = { movieTitle: 'Dune' };
    let turn = 0;
    const { runAgent, calls } = fakeRunner(() => reply(turn++ === 0 ? { message: 'first', bookingSummary } : { message: 'second' }));
    const { m, service } = await buildService(runAgent);

    const first = await service.streamTurn({ userId, message: 'one' }, () => undefined);
    const second = await service.streamTurn({ userId, message: 'two' }, () => undefined);

    assert.equal(second.conversationId, first.conversationId, 'latest active conversation is reused');
    assert.deepEqual(calls[1]?.history, [
      { role: 'user', content: 'one' },
      { role: 'assistant', content: 'first' },
    ]);
    assert.equal((await m.conversationRepository.findById(first.conversationId))?.draft, null);
    assert.equal((await m.messageRepository.getRecentMessages(first.conversationId)).length, 4);
  });

  it('honours an explicit conversation id and does not hand out another user\'s conversation', async () => {
    const owner = await seedUser('Owner');
    const other = await seedUser('Other');
    const { runAgent } = fakeRunner(reply());
    const { service } = await buildService(runAgent);

    const first = await service.streamTurn({ userId: owner, message: 'hi' }, () => undefined);
    const again = await service.streamTurn({ userId: owner, message: 'again', conversationId: first.conversationId }, () => undefined);
    assert.equal(again.conversationId, first.conversationId);

    const stranger = await service.streamTurn({ userId: other, message: 'hey', conversationId: first.conversationId }, () => undefined);
    assert.notEqual(stranger.conversationId, first.conversationId);
  });

  it('serves a guest turn with a null user: stored as a guest conversation, guest history as fallback, no memory extraction', async () => {
    const { runAgent, calls } = fakeRunner(reply({ message: 'welcome' }));
    const { m, service, extractions, summarized } = await buildService(runAgent);

    const result = await service.streamTurn(
      {
        userId: null,
        message: 'hello',
        guestHistory: [
          { role: 'user', content: 'earlier' },
          { role: 'system', content: 'dropped' },
          { role: 'assistant', content: 'earlier answer' },
        ],
      },
      () => undefined
    );
    await service.settled();

    assert.equal((await m.conversationRepository.findById(result.conversationId))?.userId, null);
    assert.deepEqual(calls[0]?.history, [
      { role: 'user', content: 'earlier' },
      { role: 'assistant', content: 'earlier answer' },
    ]);
    assert.equal(calls[0]?.userId, null);
    assert.deepEqual(extractions, []);
    assert.deepEqual(summarized, [result.conversationId], 'summaries still run for guests');

    // The stored conversation wins over client supplied history on later turns.
    const next = await service.streamTurn(
      { userId: null, message: 'more', conversationId: result.conversationId, guestHistory: [{ role: 'user', content: 'ignored' }] },
      () => undefined
    );
    assert.equal(next.conversationId, result.conversationId);
    assert.deepEqual(calls[1]?.history.map((h) => h.content), ['hello', 'welcome']);
  });

  it('extracts memories from signed-in users with the persisted user message id, in the background', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply());
    const { m, service, extractions, summarized } = await buildService(runAgent);

    const result = await service.streamTurn({ userId, message: 'I prefer IMAX' }, () => undefined);
    await service.settled();

    const [userMessage] = await m.messageRepository.getRecentMessages(result.conversationId);
    assert.deepEqual(extractions, [
      { userId, conversationId: result.conversationId, messageId: userMessage?.id, text: 'I prefer IMAX' },
    ]);
    assert.deepEqual(summarized, [result.conversationId]);
  });

  it('runs the real memory extractor and summary service end to end', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply());
    const m = await load();
    const { service } = await buildService(runAgent, {
      memoryExtractor: m.memoryExtractor,
      summaries: m.conversationSummaryService,
    });

    await service.streamTurn({ userId, message: 'I prefer IMAX' }, () => undefined);
    await service.settled();

    const preferences = await m.userPreferenceRepository.getUserPreferences(userId);
    assert.deepEqual(preferences.map((p) => [p.key, p.value]), [['preferred_format', 'IMAX']]);
  });

  it('background failures never fail the turn', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply());
    const { service } = await buildService(runAgent, {
      memoryExtractor: {
        extractAndPersist: async () => {
          throw new Error('vector store down');
        },
      },
      summaries: {
        summarizeIfNeeded: async () => {
          throw new Error('summary down');
        },
      },
    });
    const result = await service.streamTurn({ userId, message: 'I love horror' }, () => undefined);
    assert.equal(result.message, 'Here is what I found.');
    await assert.doesNotReject(() => service.settled());
  });

  it('settles the budget with the usage reported by the agent (real ai_usage accounting)', async () => {
    const userId = await seedUser();
    const usage: UsageMessage[] = [{ usage_metadata: { input_tokens: 2000, output_tokens: 1000 } }];
    const { runAgent } = fakeRunner(reply(), usage);
    const { m, service, budgetCalls } = await buildService(runAgent);

    await service.streamTurn({ userId, message: 'hi' }, () => undefined);

    const month = m.currentMonthKey();
    assert.deepEqual(budgetCalls, [{ month, messages: usage }]);
    const expected = Math.min(m.CHAT_CONFIG.REQUEST_RESERVE_USD, m.calculateCostUsd(2000, 1000)); // reserve minus the refund of the unused part
    const spent = await m.aiUsageRepository.getSpentUsd(month);
    assert.ok(Math.abs(spent - expected) < 1e-6, `spent ${spent} expected ${expected}`);
  });

  it('keeps the user message, skips the assistant message and still settles when the agent fails', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(() => {
      throw Object.assign(new Error('model unreachable'), { code: 'UPSTREAM_DOWN' });
    }, [{ usage_metadata: { input_tokens: 5, output_tokens: 5 } }]);
    const { m, service, budgetCalls, extractions } = await buildService(runAgent);

    await assert.rejects(() => service.streamTurn({ userId, message: 'hello' }, () => undefined), /model unreachable/);
    await service.settled();

    const conversation = await m.conversationRepository.findLatestActiveByUser(userId);
    assert.ok(conversation);
    const stored = await m.messageRepository.getRecentMessages(conversation.id);
    assert.deepEqual(stored.map((msg) => msg.role), ['user']);
    assert.equal(budgetCalls.length, 1);
    assert.deepEqual(extractions, []);
  });

  it('rejects with BUDGET_EXCEEDED (429) before creating anything when the monthly budget is spent', async () => {
    const userId = await seedUser();
    const { runAgent, calls } = fakeRunner(reply());
    const { m, service, budgetCalls } = await buildService(runAgent);
    await m.aiUsageRepository.tryReserve(m.currentMonthKey(), m.CHAT_CONFIG.MONTHLY_BUDGET_USD, m.CHAT_CONFIG.MONTHLY_BUDGET_USD);

    await assert.rejects(
      () => service.streamTurn({ userId, message: 'hello' }, () => undefined),
      (error: { statusCode?: number; code?: string }) => error.statusCode === 429 && error.code === 'BUDGET_EXCEEDED'
    );
    assert.equal(calls.length, 0);
    assert.equal(budgetCalls.length, 0, 'nothing was reserved, nothing to settle');
    assert.equal(await m.conversationRepository.findLatestActiveByUser(userId), null);
  });
});

describe('ChatService.runTurn', () => {
  it('returns the legacy response shape with status collecting / ready', async () => {
    const userId = await seedUser();
    let turn = 0;
    const bookingSummary = { movieTitle: 'Dune' };
    const { runAgent } = fakeRunner(() => reply(turn++ === 0 ? {} : { bookingSummary }));
    const { service } = await buildService(runAgent);

    const collecting = await service.runTurn({ userId, message: 'hi' });
    assert.equal(collecting.status, 'collecting');
    assert.deepEqual(Object.keys(collecting).sort(), [
      'bookingState',
      'bookingSummary',
      'conversationId',
      'generativeWidgets',
      'message',
      'status',
    ]);
    const ready = await service.runTurn({ userId, message: 'book' });
    assert.equal(ready.status, 'ready');
    assert.deepEqual(ready.bookingSummary, bookingSummary);
  });

  it('answers with the default reply (and stores it) when the agent says nothing', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply({ message: '' }));
    const { m, service } = await buildService(runAgent);
    const result = await service.runTurn({ userId, message: 'hi' });
    assert.equal(result.message, m.DEFAULT_ASSISTANT_REPLY);
    const stored = await m.messageRepository.getRecentMessages(result.conversationId);
    assert.equal(stored.at(-1)?.content, m.DEFAULT_ASSISTANT_REPLY);

    // The streaming path does not invent text.
    const streamed = await service.streamTurn({ userId, message: 'again' }, () => undefined);
    assert.equal(streamed.message, '');
  });

  it('maps agent failures: budget -> 429, unavailable -> 503, outages keep their code, DB rule breaks -> 500, the rest -> 502', async () => {
    const userId = await seedUser();
    const failures: Array<[unknown, number, string]> = [
      [Object.assign(new Error('limit'), { code: 'BUDGET_EXCEEDED' }), 429, 'BUDGET_EXCEEDED'],
      [Object.assign(new Error('no key'), { code: 'ASSISTANT_UNAVAILABLE' }), 503, 'ASSISTANT_UNAVAILABLE'],
      [new Error('socket hang up'), 502, 'ASSISTANT_UPSTREAM_ERROR'],
      [Object.assign(new Error('pg'), { code: '23505' }), 500, 'INTERNAL_ERROR'],
      [Object.assign(new Error('pg down'), { code: '57P01' }), 503, 'DATABASE_UNAVAILABLE'],
      [Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }), 503, 'SERVICE_UNAVAILABLE'],
      [Object.assign(new Error('Rate limit reached'), { status: 429, name: 'RateLimitError' }), 503, 'UPSTREAM_RATE_LIMITED'],
    ];
    for (const [failure, status, code] of failures) {
      const { service } = await buildService(async () => {
        throw failure;
      });
      await assert.rejects(
        () => service.runTurn({ userId, message: 'hi' }),
        (error: { statusCode?: number; code?: string }) => error.statusCode === status && error.code === code
      );
    }
  });

  it('lets an ApiError from the agent (e.g. MCP unavailable) pass through unchanged', async () => {
    const userId = await seedUser();
    const m = await load();
    const { service } = await buildService(async () => {
      throw m.ApiError.serviceUnavailable('MCP tools service is unavailable: down');
    });
    await assert.rejects(
      () => service.runTurn({ userId, message: 'hi' }),
      (error: { statusCode?: number; code?: string }) => error.statusCode === 503 && error.code === 'SERVICE_UNAVAILABLE'
    );
  });
});

describe('ChatService conversations', () => {
  it('getConversation returns the legacy shape with the last messages, or null', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply({ message: 'yo' }));
    const { service } = await buildService(runAgent);

    assert.equal(await service.getConversation(userId), null);
    const turn = await service.streamTurn({ userId, message: 'hey' }, () => undefined);

    const conversation = await service.getConversation(userId, turn.conversationId);
    assert.equal(conversation?._id, turn.conversationId);
    assert.equal(conversation?.user, userId);
    assert.equal(conversation?.isActive, true);
    assert.deepEqual(conversation?.messages.map((msg) => [msg.role, msg.content]), [
      ['user', 'hey'],
      ['assistant', 'yo'],
    ]);
    assert.ok(conversation?.messages[0]?._id);
    assert.equal((await service.getConversation(userId))?._id, turn.conversationId, 'defaults to the latest active chat');
    assert.equal(await service.getConversation(null, turn.conversationId), null, 'guests cannot read a user conversation');
  });

  it('startNewConversation closes earlier chats of a user and returns a fresh id', async () => {
    const userId = await seedUser();
    const { runAgent } = fakeRunner(reply());
    const { service, m } = await buildService(runAgent);
    const turn = await service.streamTurn({ userId, message: 'hey' }, () => undefined);

    const fresh = await service.startNewConversation(userId);
    assert.notEqual(fresh, turn.conversationId);
    assert.equal((await m.conversationRepository.findById(turn.conversationId))?.isActive, false);
    assert.equal((await m.conversationRepository.findLatestActiveByUser(userId))?.id, fresh);

    const guestConversation = await service.startNewConversation(null);
    assert.match(guestConversation, /^[0-9a-f-]{36}$/);
  });
});
