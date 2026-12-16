import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';

const { runAgentStream, widgetFromToolOutput } = await import('../src/modules/chat/agent/stream-handler.js');
const { extractJsonPayload, parseAgentEvent, chunkText } = await import('../src/modules/chat/agent/stream-events.js');
type StreamHandlerDeps = import('../src/modules/chat/agent/stream-handler.js').StreamHandlerDeps;
type StreamingAgent = import('../src/modules/chat/agent/agent.factory.js').StreamingAgent;
type AgentEmittedEvent = import('../src/modules/chat/chat.types.js').AgentEmittedEvent;
type BookingSession = import('../src/modules/booking-sessions/booking-session.types.js').BookingSession;
type AgentContext = import('../src/modules/context/context.types.js').AgentContext;
type CreateAgentEventInput = import('../src/modules/chat/conversation.types.js').CreateAgentEventInput;

const CONVERSATION_ID = '11111111-1111-4111-8111-111111111111';

// --- fakes -----------------------------------------------------------------

const fakeAgent = (events: unknown[], failWith?: Error): StreamingAgent & { inputs: unknown[] } => {
  const inputs: unknown[] = [];
  return {
    provider: 'ollama',
    modelName: 'fake-model',
    inputs,
    streamEvents: (input, options) => {
      inputs.push({ input, options });
      return (async function* () {
        for (const event of events) yield event;
        if (failWith) throw failWith;
      })();
    },
  };
};

const session = (overrides: Partial<BookingSession> = {}): BookingSession => ({
  id: 'session-1',
  userId: null,
  conversationId: CONVERSATION_ID,
  movieId: null,
  movieTitle: null,
  showId: null,
  theatreId: 'QuickShow Cinema Main',
  seatCount: 0,
  selectedSeats: [],
  status: 'browsing',
  version: 1,
  slots: {},
  temporaryPreferences: [],
  pendingConfirmation: null,
  expiresAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const context = (bookingState: BookingSession | null): AgentContext => ({
  recentMessages: [],
  conversationSummary: null,
  bookingState,
  userPreferences: [],
  relevantMemories: [],
  recentBookings: [],
});

interface Harness {
  deps: StreamHandlerDeps;
  created: CreateAgentEventInput[];
  toolResults: Array<{ toolName: string; output: unknown }>;
  emitted: AgentEmittedEvent[];
  clock: { value: number };
}

const harness = (options: { failBookingUpdate?: boolean; failEventSave?: boolean } = {}): Harness => {
  const created: CreateAgentEventInput[] = [];
  const toolResults: Harness['toolResults'] = [];
  const clock = { value: 1_000 };
  const deps: StreamHandlerDeps = {
    now: () => clock.value,
    agentEvents: {
      createEvent: async (input) => {
        created.push(input);
        if (options.failEventSave) throw new Error('db down');
        return {} as never;
      },
    },
    bookingSessions: {
      handleToolResult: async (current, toolName, output) => {
        toolResults.push({ toolName, output });
        if (options.failBookingUpdate) throw new Error('conflict');
        return current ? { ...current, version: current.version + 1, status: 'show_selected' } : current;
      },
    },
  };
  return { deps, created, toolResults, emitted: [], clock };
};

const toolMessage = (payload: unknown) => ({ content: JSON.stringify(payload) });
const toolEnd = (name: string, output: unknown, runId = `run-${name}`) => ({
  event: 'on_tool_end',
  name,
  run_id: runId,
  data: { output },
});
const toolStart = (name: string, input: unknown = {}, runId = `run-${name}`) => ({
  event: 'on_tool_start',
  name,
  run_id: runId,
  data: { input },
});
const token = (content: unknown) => ({ event: 'on_chat_model_stream', data: { chunk: { content } } });

const run = (
  agent: StreamingAgent,
  h: Harness,
  extra: Partial<Parameters<typeof runAgentStream>[0]> = {}
) =>
  runAgentStream(
    {
      agent,
      message: 'hello',
      history: [],
      onEvent: (event) => h.emitted.push(event),
      userId: null,
      conversationId: CONVERSATION_ID,
      context: null,
      ...extra,
    },
    h.deps
  );

// --- tests -----------------------------------------------------------------

describe('runAgentStream: text', () => {
  it('streams tokens, trims the final answer and ignores unrelated events', async () => {
    const h = harness();
    const agent = fakeAgent([
      { event: 'on_chat_model_start' },
      { event: 'on_chain_start', name: 'x' },
      token('  Hello'),
      token(' there '),
      token(''),
      token([{ type: 'text', text: '!' }, 'ok', { type: 'image' }]),
      { event: 'on_something_else' },
      null,
      'garbage',
    ]);
    const result = await run(agent, h);

    assert.deepEqual(h.emitted, [
      { type: 'token', token: '  Hello' },
      { type: 'token', token: ' there ' },
      { type: 'token', token: '!ok' },
    ]);
    assert.equal(result.message, 'Hello there !ok');
    assert.equal(result.bookingSummary, null);
    assert.deepEqual(result.generativeWidgets, []);
    assert.equal(result.bookingState, null);
  });

  it('sends history (mapped to user/assistant roles) before the new message, with the v2 / recursion options', async () => {
    const h = harness();
    const agent = fakeAgent([]);
    await run(agent, h, {
      message: 'and now?',
      history: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello!' },
      ],
    });
    assert.deepEqual(agent.inputs, [
      {
        input: {
          messages: [
            { role: 'user', content: 'hi' },
            { role: 'assistant', content: 'hello!' },
            { role: 'user', content: 'and now?' },
          ],
        },
        options: { version: 'v2', recursionLimit: 8 },
      },
    ]);
  });
});

describe('runAgentStream: tools', () => {
  it('emits tool_start/tool_end/ui, persists agent events and measures the duration', async () => {
    const h = harness();
    const movies = [{ id: 'tt1', title: 'Interstellar' }];
    const agent = {
      provider: 'ollama' as const,
      modelName: 'fake',
      streamEvents: () =>
        (async function* () {
          yield toolStart('list_movies_by_genre', '{"genre":"Sci-Fi"}');
          h.clock.value = 1_250;
          yield toolEnd('list_movies_by_genre', toolMessage({ genre: 'Sci-Fi', movies }));
          yield token('Here you go');
        })(),
    };
    const result = await run(agent, h);

    const widget = { type: 'movie_grid', genre: 'Sci-Fi', movies };
    assert.deepEqual(h.emitted, [
      { type: 'tool_start', tool: 'list_movies_by_genre', toolName: 'list_movies_by_genre', input: { genre: 'Sci-Fi' }, timestamp: 1_000 },
      {
        type: 'tool_end',
        tool: 'list_movies_by_genre',
        toolName: 'list_movies_by_genre',
        output: { genre: 'Sci-Fi', movies },
        durationMs: 250,
        widget,
      },
      { type: 'ui', widget },
      { type: 'token', token: 'Here you go' },
    ]);
    assert.deepEqual(result.generativeWidgets, [widget]);

    assert.equal(h.created.length, 2);
    assert.deepEqual(h.created[0], {
      conversationId: CONVERSATION_ID,
      type: 'tool:start',
      toolName: 'list_movies_by_genre',
      status: 'running',
      metadata: { input: { genre: 'Sci-Fi' } },
      startedAt: new Date(1_000),
    });
    assert.deepEqual(h.created[1], {
      conversationId: CONVERSATION_ID,
      type: 'tool:success',
      toolName: 'list_movies_by_genre',
      status: 'success',
      metadata: { output: { genre: 'Sci-Fi', movies } },
      completedAt: new Date(1_250),
      durationMs: 250,
    });
  });

  it('keeps a plain-text tool input as a string and times parallel calls of the same tool by run id', async () => {
    const h = harness();
    const agent = fakeAgent([
      toolStart('get_movie_details', 'Dune', 'a'),
      toolStart('get_movie_details', 'Heat', 'b'),
      toolEnd('get_movie_details', { text: JSON.stringify({ title: 'Dune' }) }, 'a'),
      toolEnd('get_movie_details', { text: JSON.stringify({ title: 'Heat' }) }, 'b'),
    ]);
    await run(agent, h);
    const starts = h.emitted.filter((e) => e.type === 'tool_start');
    assert.deepEqual(starts.map((e) => (e.type === 'tool_start' ? e.input : null)), ['Dune', 'Heat']);
    const ends = h.emitted.filter((e) => e.type === 'tool_end');
    assert.equal(ends.length, 2);
    assert.deepEqual(ends.map((e) => (e.type === 'tool_end' ? e.output : null)), [{ title: 'Dune' }, { title: 'Heat' }]);
  });

  it('a booking summary output becomes the result summary and the booking_summary widget', async () => {
    const h = harness();
    const bookingSummary = { movieTitle: 'Interstellar', showId: 's1', seats: ['A1', 'A2'], amount: 500 };
    const agent = fakeAgent([toolEnd('prepare_booking_summary', toolMessage({ success: true, bookingSummary }))]);
    const result = await run(agent, h);
    assert.deepEqual(result.bookingSummary, bookingSummary);
    assert.deepEqual(result.generativeWidgets, [{ type: 'booking_summary', bookingSummary }]);
  });

  it('applies tool results to the booking session and returns the updated state', async () => {
    const h = harness();
    const initial = session();
    const output = { showId: 's9', shows: [{ id: 's9' }] };
    const agent = fakeAgent([toolEnd('search_upcoming_shows', toolMessage(output))]);
    const result = await run(agent, h, { context: context(initial) });
    assert.deepEqual(h.toolResults, [{ toolName: 'search_upcoming_shows', output }]);
    assert.equal(result.bookingState?.version, 2);
    assert.equal(result.bookingState?.status, 'show_selected');
    assert.equal(initial.version, 1, 'the context passed in is not mutated');
    assert.deepEqual(result.generativeWidgets, [{ type: 'showtimes', shows: [{ id: 's9' }] }]);
  });

  it('does not touch the booking session when there is none', async () => {
    const h = harness();
    await run(fakeAgent([toolEnd('search_upcoming_shows', toolMessage({ showId: 's1' }))]), h);
    assert.deepEqual(h.toolResults, []);
  });

  it('a failing session update or event save never breaks the stream', async () => {
    const h = harness({ failBookingUpdate: true, failEventSave: true });
    const initial = session();
    const result = await run(
      fakeAgent([toolStart('check_show_availability'), toolEnd('check_show_availability', toolMessage({ showId: 's1', success: true })), token('done')]),
      h,
      { context: context(initial) }
    );
    assert.equal(result.message, 'done');
    assert.equal(result.bookingState, initial, 'state stays as it was when the update fails');
    assert.equal(h.created.length, 2);
  });

  it('skips event persistence without a conversation id', async () => {
    const h = harness();
    await run(fakeAgent([toolStart('x'), toolEnd('x', toolMessage({}))]), h, { conversationId: '' });
    assert.equal(h.created.length, 0);
  });
});

describe('runAgentStream: usage and failures', () => {
  it('reports token usage collected from chain_end messages', async () => {
    const h = harness();
    let usage: unknown;
    const agent = fakeAgent([
      { event: 'on_chain_end', data: { output: { messages: [{ usage_metadata: { input_tokens: 10, output_tokens: 5 } }, { content: 'no usage' }] } } },
      { event: 'on_chain_end', data: { output: { notMessages: true } } },
      { event: 'on_chain_end', data: { output: { messages: [{ usage_metadata: { input_tokens: 1, output_tokens: 'x' } }] } } },
    ]);
    await run(agent, h, { onUsage: (messages) => (usage = messages) });
    assert.deepEqual(usage, [
      { usage_metadata: { input_tokens: 10, output_tokens: 5 } },
      {},
      { usage_metadata: { input_tokens: 1 } },
    ]);
  });

  it('rethrows stream failures but still reports usage so the budget can be settled', async () => {
    const h = harness();
    let usage: unknown = 'unset';
    const agent = fakeAgent(
      [{ event: 'on_chain_end', data: { output: { messages: [{ usage_metadata: { input_tokens: 3, output_tokens: 4 } }] } } }],
      Object.assign(new Error('provider exploded'), { code: 'UPSTREAM' })
    );
    await assert.rejects(() => run(agent, h, { onUsage: (messages) => (usage = messages) }), /provider exploded/);
    assert.deepEqual(usage, [{ usage_metadata: { input_tokens: 3, output_tokens: 4 } }]);
  });

  it('rethrows when the agent cannot even start streaming', async () => {
    const h = harness();
    const agent: StreamingAgent = {
      streamEvents: () => Promise.reject(new Error('no model')),
    };
    let reported = false;
    await assert.rejects(() => run(agent, h, { onUsage: () => (reported = true) }), /no model/);
    assert.equal(reported, true);
  });
});

describe('widgetFromToolOutput', () => {
  it('movies win over shows, shows over booking summary, summary over seats', () => {
    assert.equal(widgetFromToolOutput({ movies: [1], shows: [2], bookingSummary: { a: 1 } })?.type, 'movie_grid');
    assert.equal(widgetFromToolOutput({ shows: [2], bookingSummary: { a: 1 } })?.type, 'showtimes');
    assert.deepEqual(widgetFromToolOutput({ bookings: [{ bookingId: 'b1' }], bookingSummary: { a: 1 } }), { type: 'my_bookings', bookings: [{ bookingId: 'b1' }] });
    assert.equal(widgetFromToolOutput({ bookings: [] }), null);
    assert.equal(widgetFromToolOutput({ bookingSummary: { a: 1 }, seats: ['A1'], showId: 's' })?.type, 'booking_summary');
    assert.equal(widgetFromToolOutput({ seats: ['A1'], showId: 's' })?.type, 'seat_picker');
  });

  it('empty lists and non-objects yield no widget', () => {
    for (const output of [null, undefined, 'text', 42, [], {}, { movies: [] }, { shows: [] }, { seats: ['A1'] }]) {
      assert.equal(widgetFromToolOutput(output), null, JSON.stringify(output));
    }
  });

  it('seat picker carries the contract fields with sensible defaults', () => {
    assert.deepEqual(widgetFromToolOutput({ occupiedSeats: ['A1'], showId: 42 }), {
      type: 'seat_picker',
      showId: '42',
      movieTitle: 'Movie Show',
      selectedSeats: [],
      ticketCount: 1,
      pricePerTicket: 0,
      totalAmount: 0,
      occupiedSeats: ['A1'],
      date: null,
      time: null,
    });
    assert.deepEqual(
      widgetFromToolOutput({
        showId: 's1',
        movieTitle: 'Dune',
        seats: ['B1', 'B2'],
        pricePerTicket: 250,
        totalAmount: 500,
        date: '2026-12-20',
        time: '18:00',
        occupiedSeats: ['A1'],
      }),
      {
        type: 'seat_picker',
        showId: 's1',
        movieTitle: 'Dune',
        selectedSeats: ['B1', 'B2'],
        ticketCount: 2,
        pricePerTicket: 250,
        totalAmount: 500,
        occupiedSeats: ['A1'],
        date: '2026-12-20',
        time: '18:00',
      }
    );
  });
});

describe('stream event helpers', () => {
  it('extractJsonPayload unwraps ToolMessage / MCP content blocks and parses JSON', () => {
    assert.deepEqual(extractJsonPayload({ content: '{"a":1}' }), { a: 1 });
    assert.deepEqual(extractJsonPayload({ content: [{ type: 'text', text: '{"a":2}' }] }), { a: 2 });
    assert.deepEqual(extractJsonPayload([{ type: 'text', text: '{"a":3}' }]), { a: 3 });
    assert.deepEqual(extractJsonPayload({ text: '{"a":4}' }), { a: 4 });
    assert.deepEqual(extractJsonPayload('{"a":5}'), { a: 5 });
    assert.deepEqual(extractJsonPayload({ already: 'parsed' }), { already: 'parsed' });
    assert.equal(extractJsonPayload('plain text'), 'plain text');
    assert.equal(extractJsonPayload(undefined), undefined);
    assert.equal(extractJsonPayload(null), null);
  });

  it('chunkText handles strings, block arrays and junk', () => {
    assert.equal(chunkText({ content: 'abc' }), 'abc');
    assert.equal(chunkText({ content: ['a', { text: 'b' }, { other: 1 }, 7] }), 'ab');
    assert.equal(chunkText({ content: 5 }), '');
    assert.equal(chunkText(null), '');
  });

  it('parseAgentEvent ignores malformed events and defaults a missing tool name', () => {
    assert.equal(parseAgentEvent(undefined), null);
    assert.equal(parseAgentEvent([]), null);
    assert.equal(parseAgentEvent({ event: 'on_chain_end', data: {} }), null);
    assert.deepEqual(parseAgentEvent({ event: 'on_tool_start', data: { input: 1 } }), {
      kind: 'tool_start',
      name: 'unknown_tool',
      runId: null,
      input: 1,
    });
  });
});

describe('runAgentStream: seat recommendation exposure', () => {
  type RecordedRecommendation = Parameters<NonNullable<StreamHandlerDeps['recommendations']>['record']>[0];
  const USER = '22222222-2222-4222-8222-222222222222';
  const seatOutput = { showId: 'show-1', movieTitle: 'Dune', ticketCount: 2, seats: ['G4', 'G5'], occupiedSeats: ['A1', 'G6'] };

  const withRecommendations = (options: { fail?: boolean } = {}) => {
    const h = harness();
    const recorded: RecordedRecommendation[] = [];
    h.deps.recommendations = {
      record: async (input) => {
        recorded.push(input);
        if (options.fail) throw new Error('db down');
        return {} as never;
      },
    };
    return { h, recorded };
  };

  const seatAgent = (output: unknown = seatOutput, name = 'suggest_contiguous_seats') =>
    fakeAgent([toolStart(name), toolEnd(name, toolMessage(output))]);

  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('logs what was offered and what was free, and tags the widget with the recommendation id', async () => {
    const { h, recorded } = withRecommendations();
    const result = await run(seatAgent(), h, { userId: USER, context: context(session({ id: 'sess-9', userId: USER })) });
    await settle();

    assert.equal(recorded.length, 1);
    const [entry] = recorded;
    assert.equal(entry?.userId, USER);
    assert.equal(entry?.sessionId, 'sess-9');
    assert.equal(entry?.kind, 'seat');
    assert.deepEqual(entry?.recommendedOptions, [['G4', 'G5']]);
    assert.deepEqual(entry?.displayedAlternatives, [['G4', 'G5']]);
    assert.deepEqual(entry?.context, { showId: 'show-1', ticketCount: 2, tool: 'suggest_contiguous_seats', personalised: false });
    assert.equal(entry?.policyVersion, 'v1');

    const free = entry?.availableAlternatives as string[];
    assert.equal(free.length, 90 - 2);
    assert.ok(!free.includes('A1') && !free.includes('G6'));
    assert.ok(free.includes('G4') && free.includes('J9'));

    const widget = result.generativeWidgets[0];
    assert.equal(widget?.type, 'seat_picker');
    assert.equal(widget?.type === 'seat_picker' ? widget.recommendationId : null, entry?.id);
    assert.match(entry?.id ?? '', /^[0-9a-f-]{36}$/);
    // The same widget reaches the client.
    assert.deepEqual(h.emitted.find((e) => e.type === 'ui'), { type: 'ui', widget });
  });

  it('a preference-ranked answer logs the next best groups, in order, under its own policy version', async () => {
    const { h, recorded } = withRecommendations();
    await run(seatAgent({ ...(seatOutput as object), alternatives: [['G5', 'G6'], ['F4', 'F5']], unmetPreferences: [] }), h, { userId: USER });
    await settle();
    const [entry] = recorded;
    assert.deepEqual(entry?.displayedAlternatives, [['G4', 'G5'], ['G5', 'G6'], ['F4', 'F5']]);
    assert.deepEqual(entry?.recommendedOptions, [['G4', 'G5']]);
    assert.equal(entry?.policyVersion, 'v2-preference-ranked');
    assert.equal((entry?.context as { personalised: boolean }).personalised, true);
  });

  it('leaves the widget exactly as before for guests, and logs nothing', async () => {
    const { h, recorded } = withRecommendations();
    const result = await run(seatAgent(), h, { userId: null });
    await settle();
    assert.deepEqual(recorded, []);
    assert.equal(result.generativeWidgets[0] && 'recommendationId' in result.generativeWidgets[0], false);
  });

  it('works without an active session and without the optional dependency', async () => {
    const { h, recorded } = withRecommendations();
    await run(seatAgent(), h, { userId: USER });
    await settle();
    assert.equal(recorded[0]?.sessionId, null);

    const plain = harness(); // no `recommendations` dep
    const result = await run(seatAgent(), plain, { userId: USER });
    assert.equal(result.generativeWidgets[0]?.type, 'seat_picker');
    assert.equal('recommendationId' in (result.generativeWidgets[0] ?? {}), false);
  });

  it('does not log for other tools, or when no seats were suggested', async () => {
    const { h, recorded } = withRecommendations();
    await run(seatAgent(seatOutput, 'check_show_availability'), h, { userId: USER });
    await run(seatAgent({ ...seatOutput, seats: [] }), h, { userId: USER });
    await settle();
    assert.deepEqual(recorded, []);
  });

  it('a failing log never fails the turn', async () => {
    const { h, recorded } = withRecommendations({ fail: true });
    const result = await run(seatAgent(), h, { userId: USER });
    await settle();
    assert.equal(recorded.length, 1);
    assert.equal(result.generativeWidgets[0]?.type, 'seat_picker');
  });
});

describe('runAgentStream: genre search evidence', () => {
  const USER = '22222222-2222-4222-8222-222222222222';
  const genreAgent = (name = 'list_movies_by_genre') =>
    fakeAgent([toolStart(name), toolEnd(name, toolMessage({ genre: 'Sci-Fi', movies: [{ id: 'tt1', title: 'Dune' }] }))]);
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('records a genre search for a signed-in user', async () => {
    const h = harness();
    const seen: unknown[][] = [];
    h.deps.searches = { recordGenreSearch: async (...args) => void seen.push(args) };
    await run(genreAgent(), h, { userId: USER });
    await settle();
    assert.deepEqual(seen, [[USER, CONVERSATION_ID, 'Sci-Fi']]);
  });

  it('ignores guests, other tools and a failing recorder', async () => {
    const h = harness();
    const seen: unknown[][] = [];
    h.deps.searches = { recordGenreSearch: async (...args) => void seen.push(args) };
    await run(genreAgent(), h, { userId: null });
    await run(genreAgent('list_all_movies'), h, { userId: USER });
    assert.deepEqual(seen, []);

    h.deps.searches = { recordGenreSearch: async () => { throw new Error('db down'); } };
    const result = await run(genreAgent(), h, { userId: USER });
    await settle();
    assert.equal(result.generativeWidgets[0]?.type, 'movie_grid');
  });
});
