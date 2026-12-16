import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MOVIE_ID, SHOW_1, USER_A, USER_B, seedCatalog } from './helpers/booking-fixtures.js';
import { seedConversation } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await testDb.reset();
  await seedCatalog(testDb);
});
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const load = async () => ({
  ...(await import('../src/modules/context/context.builder.js')),
  ...(await import('../src/modules/context/context.serializer.js')),
  ...(await import('../src/modules/context/context.types.js')),
  ...(await import('../src/modules/context/context.repository.js')),
  memory: await import('../src/modules/memory/memory.retriever.js'),
  sessions: await import('../src/modules/booking-sessions/booking-session.repository.js'),
  messages: (await import('../src/modules/chat/message.repository.js')).messageRepository,
  prefs: (await import('../src/modules/memory/user-preference.repository.js')).userPreferenceRepository,
  summaries: (await import('../src/modules/chat/conversation-summary.repository.js')).conversationSummaryRepository,
});

describe('ContextBuilder.classifyIntent', () => {
  it('maps messages onto intents in priority order', async () => {
    const { ContextBuilder, INTENT_TYPES } = await load();
    const builder = new ContextBuilder();
    assert.equal(builder.classifyIntent('Please book 2 seats'), INTENT_TYPES.BOOKING_ACTION);
    assert.equal(builder.classifyIntent('Recommend something good'), INTENT_TYPES.RECOMMENDATION);
    assert.equal(builder.classifyIntent('show my bookings'), INTENT_TYPES.HISTORY);
    assert.equal(builder.classifyIntent('which movie did you mention'), INTENT_TYPES.CONVERSATION_REFERENCE);
    assert.equal(builder.classifyIntent('hello'), INTENT_TYPES.GENERAL);
    assert.equal(builder.classifyIntent(), INTENT_TYPES.GENERAL);
  });
});

describe('ContextBuilder + ContextSerializer (real repositories)', () => {
  it('assembles the tiered context and serialises it without leaking ids', async () => {
    const { ContextBuilder, ContextSerializer, sessions, messages, prefs, summaries } = await load();
    const conversationId = await seedConversation(USER_A);
    await sessions.bookingSessionRepository.create({
      userId: USER_A,
      conversationId,
      movieId: MOVIE_ID,
      selectedSeats: ['G10', 'G11'],
      seatCount: 2,
      status: 'review',
    });
    await prefs.upsertPreference({ userId: USER_A, key: 'preferred_format', value: 'IMAX' });
    await messages.createMessage({ conversationId, role: 'user', content: 'Find 2 seats for The Matrix' });
    await summaries.upsertSummary(conversationId, 'Talked about sci-fi.', null);

    const context = await new ContextBuilder().build({
      userId: USER_A,
      conversationId,
      userMessage: 'Recommend something good',
    });

    assert.equal(context.bookingState?.movieTitle, 'The Matrix');
    assert.equal(context.userPreferences.length, 1);
    assert.equal(context.recentMessages.length, 1);
    assert.equal(context.conversationSummary, 'Talked about sci-fi.');
    assert.deepEqual(context.recentBookings, []);
    assert.equal(typeof context.contextBuilderMs, 'number');

    const text = new ContextSerializer().serialize(context, '  Confirm booking ');
    assert.ok(text.includes('## CURRENT BOOKING SESSION\nStatus: review'));
    assert.ok(text.includes('Movie: The Matrix'));
    assert.ok(text.includes('Seats requested: 2'));
    assert.ok(text.includes('Selected seats: G10, G11'));
    assert.ok(text.includes('## USER PREFERENCES\n- preferred_format: IMAX (explicit)'));
    assert.ok(text.includes('## CONVERSATION SUMMARY\nTalked about sci-fi.'));
    assert.ok(text.includes('## RECENT CONVERSATION\nUser: Find 2 seats for The Matrix'));
    assert.ok(text.endsWith('## CURRENT REQUEST\nConfirm booking'));
    assert.ok(!text.includes(conversationId), 'conversation id never reaches the prompt');
  });

  it('guests get no preferences, memories or bookings', async () => {
    const { ContextBuilder } = await load();
    const conversationId = await seedConversation(null);
    const context = await new ContextBuilder().build({ userId: null, conversationId, userMessage: 'my bookings' });
    assert.equal(context.bookingState, null);
    assert.deepEqual(context.userPreferences, []);
    assert.deepEqual(context.relevantMemories, []);
    assert.deepEqual(context.recentBookings, []);
    assert.equal(context.conversationSummary, null);
  });

  it('loads past paid bookings only for history/recommendation intents and only the confirmed ones', async () => {
    const { ContextBuilder } = await load();
    await testDb.exec(`
      INSERT INTO bookings (user_id, show_id, seat_ids, amount, status, created_at) VALUES
        ('${USER_A}', '${SHOW_1}', '{A1,A2}', 500, 'CONFIRMED', now() - interval '2 days'),
        ('${USER_A}', '${SHOW_1}', '{B1}', 250, 'PENDING', now() - interval '1 day'),
        ('${USER_A}', '${SHOW_1}', '{C1}', 250, 'CONFIRMED', now() - interval '3 days'),
        ('${USER_B}', '${SHOW_1}', '{D1}', 250, 'CONFIRMED', now());
    `);
    const conversationId = await seedConversation(USER_A);
    const builder = new ContextBuilder();

    const history = await builder.build({ userId: USER_A, conversationId, userMessage: 'show my past bookings' });
    assert.equal(history.recentBookings.length, 2);
    const [latest, older] = history.recentBookings;
    assert.equal(latest?.movieTitle, 'The Matrix');
    assert.deepEqual(latest?.seats, ['A1', 'A2']);
    assert.equal(latest?.amount, 500);
    assert.deepEqual(older?.seats, ['C1']);
    assert.match(latest?.createdAt ?? '', /^\d{4}-\d{2}-\d{2}T/);

    const booking = await builder.build({ userId: USER_A, conversationId, userMessage: 'book two seats' });
    assert.deepEqual(booking.recentBookings, []);
  });

  it('degrades to no past bookings when the lookup fails', async () => {
    const { ContextBuilder, INTENT_TYPES } = await load();
    const builder = new ContextBuilder({
      pastBookingsRepo: {
        findRecentPaidBookings: async () => {
          throw new Error('boom');
        },
      },
    });
    assert.deepEqual(await builder.getRelevantBookings({ userId: USER_A, intent: INTENT_TYPES.HISTORY }), []);
    assert.deepEqual(await builder.getRelevantBookings({ userId: null, intent: INTENT_TYPES.HISTORY }), []);
  });
});

describe('ContextBuilder with injected fakes', () => {
  it('skips semantic memory for booking actions and passes retriever results through otherwise', async () => {
    const { ContextBuilder, memory } = await load();
    const retrieved: Array<{ intent?: string }> = [];
    const fakeRetriever = new memory.MemoryRetriever(null, {
      create: async () => ({}) as never,
      findByUser: async () => [{ content: 'User prefers IMAX format movies.' } as never],
      searchByKeyword: async () => [],
    });
    const spy = {
      retrieve: async (params: Parameters<typeof fakeRetriever.retrieve>[0]) => {
        retrieved.push({ intent: params.intent });
        return fakeRetriever.retrieve(params);
      },
    };
    const conversationId = await seedConversation(USER_A);
    const builder = new ContextBuilder({ retriever: spy });

    const booking = await builder.build({ userId: USER_A, conversationId, userMessage: 'book seats' });
    assert.deepEqual(booking.relevantMemories, []);
    const general = await builder.build({ userId: USER_A, conversationId, userMessage: 'hello there' });
    assert.equal(general.relevantMemories.length, 1);
    assert.deepEqual(retrieved.map((r) => r.intent), ['booking_action', 'general']);
  });
});

describe('ContextSerializer', () => {
  it('returns an empty string without a context and omits empty sections', async () => {
    const { ContextSerializer } = await load();
    const serializer = new ContextSerializer();
    assert.equal(serializer.serialize(null), '');
    assert.equal(serializer.serialize(undefined, 'x'), '');
    const empty = {
      recentMessages: [],
      conversationSummary: null,
      bookingState: null,
      userPreferences: [],
      relevantMemories: [],
      recentBookings: [],
    };
    assert.equal(serializer.serialize(empty), '');
    assert.equal(serializer.serialize(empty, ' hi '), '## CURRENT REQUEST\nhi');
  });

  it('shows dislikes as "avoid", and marks this-booking-only preferences and a pending confirmation', async () => {
    const { ContextSerializer } = await load();
    const now = new Date();
    const preference = (key: string, value: string, polarity: 'positive' | 'negative') => ({
      _id: key + value,
      userId: 'u',
      key,
      value,
      polarity,
      source: 'explicit' as const,
      confidence: 1,
      status: 'active' as const,
      positiveEvidence: 0,
      negativeEvidence: 0,
      independentCount: 0,
      lastObservedAt: null,
      lastConfirmedAt: null,
      lastCalculatedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    const text = new ContextSerializer().serialize({
      recentMessages: [],
      conversationSummary: null,
      bookingState: {
        id: 's',
        userId: 'u',
        conversationId: 'c',
        movieId: null,
        movieTitle: null,
        showId: null,
        theatreId: 'QuickShow Cinema Main',
        seatCount: 0,
        selectedSeats: [],
        status: 'seats_selected',
        version: 3,
        slots: {},
        temporaryPreferences: [
          { key: 'preferred_seat_position', value: 'front', polarity: 'positive', recordedAt: now.toISOString() },
          { key: 'preferred_format', value: '3D', polarity: 'negative', recordedAt: now.toISOString() },
        ],
        pendingConfirmation: { action: 'seat_reservation', showId: null, seats: [], amount: null, requestedAt: now.toISOString() },
        expiresAt: null,
        createdAt: now,
        updatedAt: now,
      },
      userPreferences: [
        preference('preferred_seat_position', 'back', 'positive'),
        preference('preferred_genre', 'horror', 'negative'),
      ],
      relevantMemories: [],
      recentBookings: [],
    });

    // This booking's override wins over the saved preference, and says the saved one is untouched.
    assert.ok(text.includes('- preferred_seat_position: front (this booking; saved preference back stays unchanged)'));
    assert.ok(!text.includes('- preferred_seat_position: back (explicit)'));
    assert.ok(text.includes('- avoid preferred_genre: horror (explicit)'));
    assert.ok(text.includes('- avoid preferred_format: 3D (this booking)'));
    assert.ok(text.includes("Waiting for the user's explicit yes: seat_reservation"));
  });

  describe('preference resolution in the prompt', () => {
    const base = (preferences: unknown[] = [], slots: Record<string, unknown> = {}) => ({
      recentMessages: [],
      conversationSummary: null,
      bookingState: {
        id: 's', userId: 'u', conversationId: 'c', movieId: null, movieTitle: null, showId: null, theatreId: 'T',
        seatCount: 0, selectedSeats: [], status: 'browsing' as const, version: 1, slots, temporaryPreferences: [],
        pendingConfirmation: null, expiresAt: null, createdAt: new Date(), updatedAt: new Date(),
      },
      userPreferences: preferences as never[],
      relevantMemories: [],
      recentBookings: [],
    });
    const saved = (key: string, value: string) => ({
      _id: key, userId: 'u', key, value, polarity: 'positive', source: 'explicit', confidence: 1, status: 'active',
      positiveEvidence: 0, negativeEvidence: 0, independentCount: 0, lastObservedAt: null, lastConfirmedAt: null,
      lastCalculatedAt: null, createdAt: new Date(0), updatedAt: new Date(0),
    });

    it('applies what the user says in the current message before the agent answers, and keeps the saved preference', async () => {
      const { ContextSerializer } = await load();
      const text = new ContextSerializer().serialize(
        base([saved('preferred_seat_position', 'back')]),
        'book front-row seats for my friend today'
      );
      assert.ok(text.includes('- preferred_seat_position: front (this booking; saved preference back stays unchanged)'));
      assert.ok(!text.includes('preferred_seat_position: back'));
    });

    it('uses the saved preference when nothing overrides it', async () => {
      const { ContextSerializer } = await load();
      const text = new ContextSerializer().serialize(base([saved('preferred_seat_position', 'back')]), 'book two seats');
      assert.ok(text.includes('- preferred_seat_position: back (explicit)'));
    });

    it('tells the agent to ask when the user contradicts themselves, instead of picking one', async () => {
      const { ContextSerializer } = await load();
      const text = new ContextSerializer().serialize(base(), 'I always want front-row seats and I always want back-row seats');
      assert.ok(text.includes('- Ask the user which they want for preferred_seat_position: back or front.'));
    });

    it('tells the agent to ask whether a bare "I like X" should be remembered', async () => {
      const { ContextSerializer } = await load();
      const text = new ContextSerializer().serialize(base(), 'I like evening shows');
      assert.ok(text.includes('Ask whether to remember that for good or only for this booking'));
    });

    it('keeps asking while a question is pending, and stops once the user answers', async () => {
      const { ContextSerializer } = await load();
      const pending = { pendingPreference: { key: 'preferred_time', value: 'evening', polarity: 'positive' } };
      const serializer = new ContextSerializer();
      assert.ok(serializer.serialize(base([], pending), 'what is playing?').includes('Ask whether to remember'));
      assert.ok(!serializer.serialize(base([], pending), 'yes, always').includes('Ask whether to remember'));
    });
  });

  it('enforces the context limits and formats array preferences', async () => {
    const { ContextSerializer, CONTEXT_LIMITS } = await load();
    const now = new Date();
    const memory = (content: string) => ({ content }) as never;
    const text = new ContextSerializer().serialize({
      recentMessages: Array.from({ length: 25 }, (_, i) => ({
        id: `m${i}`,
        conversationId: 'c',
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        content: i === 24 ? '   ' : `message ${i}`,
        widgets: [],
        bookingSummary: null,
        createdAt: now,
        updatedAt: now,
      })),
      conversationSummary: 's'.repeat(CONTEXT_LIMITS.MAX_SUMMARY_CHARS + 500),
      bookingState: null,
      userPreferences: [{
          _id: 'p',
          userId: 'u',
          key: 'genres',
          value: ['action', 'drama'],
          polarity: 'positive',
          source: 'inferred',
          confidence: 1,
          status: 'active',
          positiveEvidence: 0,
          negativeEvidence: 0,
          independentCount: 0,
          lastObservedAt: null,
          lastConfirmedAt: null,
          lastCalculatedAt: null,
          createdAt: now,
          updatedAt: now,
        }],
      relevantMemories: Array.from({ length: 8 }, (_, i) => memory(i === 0 ? 'm'.repeat(900) : `mem ${i}`)),
      recentBookings: Array.from({ length: 5 }, (_, i) => ({
        bookingId: `b${i}`,
        movieTitle: `Movie ${i}`,
        showTime: 't',
        seats: ['A1'],
        amount: 1,
        createdAt: 'c',
      })),
    });

    assert.ok(text.includes('- genres: action, drama (inferred)'));
    const summaryLine = text.split('\n').find((line) => line.startsWith('sss')) as string;
    assert.equal(summaryLine.length, CONTEXT_LIMITS.MAX_SUMMARY_CHARS);
    const memoryLines = text.split('\n').filter((line) => line.startsWith('- m'));
    assert.equal(memoryLines.length, CONTEXT_LIMITS.MAX_MEMORIES);
    assert.equal((memoryLines[0] as string).length, 2 + CONTEXT_LIMITS.MAX_MEMORY_CHARS);
    assert.equal(text.split('\n').filter((line) => line.startsWith('- Movie')).length, CONTEXT_LIMITS.MAX_BOOKINGS);
    const conversationLines = text.split('## RECENT CONVERSATION\n')[1]?.split('\n') ?? [];
    assert.ok(!conversationLines.includes('User: message 0'), 'only the last 20 messages are kept');
    assert.ok(conversationLines.includes('User: message 20'));
    assert.ok(!conversationLines.some((line) => line.startsWith('User:  ')), 'blank messages are skipped');
  });
});
