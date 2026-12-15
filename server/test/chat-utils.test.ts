import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';
// Keep the real .env (if any) from steering the provider/model assertions below.
process.env.CHAT_MODEL = '';
process.env.NVIDIA_MODEL = '';
process.env.OLLAMA_MODEL = '';
process.env.USE_OLLAMA = '';
process.env.CHAT_PROVIDER = '';
process.env.NVIDIA_API_KEY = 'test-key';

const { CHAT_CONFIG } = await import('../src/modules/chat/chat.config.js');
const { areContiguousSeats, findContiguousSeats, getSeatAvailabilityStats, seatIds } = await import(
  '../src/modules/chat/utils/seat.utils.js'
);
const { formatShowDate, formatShowTime, getRelativeDateLabel, getTodayDateString } = await import(
  '../src/modules/chat/utils/date.utils.js'
);
const { buildSystemPrompt } = await import('../src/modules/chat/prompts/system-prompt.js');
const { BookingContext, BOOKING_FLOW_STATUS } = await import('../src/modules/chat/agent/booking-context.js');

test('CHAT_CONFIG has valid defaults', () => {
  assert.equal(CHAT_CONFIG.TIME_ZONE, 'Asia/Kolkata');
  assert.equal(CHAT_CONFIG.MAX_TICKETS, 5);
  assert.equal(CHAT_CONFIG.DEFAULT_MODEL, 'gemma4:latest');
});

test('formats shows in India Standard Time', () => {
  assert.equal(formatShowDate('2026-09-06T20:00:00.000Z'), '2026-09-07');
  assert.equal(formatShowTime('2026-09-06T12:30:00.000Z'), '18:00');
});

test('date formatting generates valid YYYY-MM-DD and relative labels', () => {
  const today = getTodayDateString();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(getRelativeDateLabel(today), 'Today');
  assert.equal(getRelativeDateLabel('1999-01-01'), '1999-01-01');
});

test('finds the first contiguous available seat group', () => {
  assert.deepEqual(findContiguousSeats({ A1: 'taken', A2: 'taken', A3: 'taken' }, 2), ['A4', 'A5']);
  assert.deepEqual(findContiguousSeats({}, 3), ['A1', 'A2', 'A3']);
});

test('rejects non-contiguous or invalid seat suggestions', () => {
  assert.equal(areContiguousSeats(['C4', 'C5']), true);
  assert.equal(areContiguousSeats(['C4', 'C6']), false);
  assert.equal(areContiguousSeats(['C4', 'D5']), false);
  assert.equal(areContiguousSeats([]), false);
  assert.deepEqual(findContiguousSeats({}, 6), []);
  assert.deepEqual(findContiguousSeats({}, 0), []);
  assert.deepEqual(findContiguousSeats({}, 1.5), []);
});

test('the grid is 10 rows of 9 seats and skips a row that cannot fit the group', () => {
  const grid = seatIds();
  assert.equal(grid.length, 10);
  assert.ok(grid.every((row) => row.length === 9));
  const rowAFull = Object.fromEntries((grid[0] as string[]).map((seat) => [seat, true]));
  assert.deepEqual(findContiguousSeats(rowAFull, 2), ['B1', 'B2']);
});

test('seat availability stats calculate correctly', () => {
  const stats = getSeatAvailabilityStats({ A1: true, A2: true, B5: true });
  assert.deepEqual(stats, { totalSeats: 90, occupiedCount: 3, availableCount: 87, isHouseFull: false });
  const full = getSeatAvailabilityStats(Object.fromEntries(seatIds().flat().map((seat) => [seat, true])));
  assert.equal(full.isHouseFull, true);
  assert.equal(getSeatAvailabilityStats(null).availableCount, 90);
});

test('system prompt documents the MCP tools, limits and optional context', () => {
  const prompt = buildSystemPrompt();
  for (const tool of [
    'list_all_movies',
    'list_movies_by_genre',
    'get_movie_details',
    'search_upcoming_shows',
    'check_show_availability',
    'suggest_contiguous_seats',
    'prepare_booking_summary',
  ]) {
    assert.ok(prompt.includes(tool), `prompt mentions ${tool}`);
  }
  assert.ok(prompt.includes(`1 to ${CHAT_CONFIG.MAX_TICKETS} tickets`));
  assert.ok(!prompt.includes('CURRENT CONTEXT & MEMORY'));
  assert.ok(buildSystemPrompt('## USER PREFERENCES\n- x: y').includes('CURRENT CONTEXT & MEMORY:\n## USER PREFERENCES'));
});

test('BookingContext defaults and serialises', () => {
  const context = new BookingContext({ movieTitle: 'Interstellar', seatIds: ['A1'] });
  assert.equal(context.status, BOOKING_FLOW_STATUS.DISCOVERING);
  assert.equal(context.theaterId, 'QuickShow Cinema Main');
  context.update({ status: BOOKING_FLOW_STATUS.SEATS_SELECTED, ticketCount: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(context)), {
    movieId: null,
    movieTitle: 'Interstellar',
    showId: null,
    theaterId: 'QuickShow Cinema Main',
    seatIds: ['A1'],
    ticketCount: 1,
    reservationId: null,
    paymentId: null,
    bookingId: null,
    totalAmount: 0,
    status: 'SEATS_SELECTED',
    expiresAt: null,
  });
});

test('resetMcpClientCache clears cached client state safely', async () => {
  const { resetMcpClientCache, closeMcpClient } = await import('../src/modules/chat/agent/mcp-client.js');
  assert.doesNotThrow(() => resetMcpClientCache());
  await assert.doesNotReject(() => closeMcpClient());
});

test('createBookingConciergeAgent configures Ollama when useOllama is true', async () => {
  const { createBookingConciergeAgent } = await import('../src/modules/chat/agent/agent.factory.js');
  const agent = await createBookingConciergeAgent({ useOllama: true, modelName: 'gemma4:latest', tools: [] });
  assert.equal(agent.provider, 'ollama');
  assert.equal(agent.modelName, 'gemma4:latest');
  assert.equal(typeof agent.streamEvents, 'function');
});

test('createBookingConciergeAgent configures the NVIDIA model when useOllama is false', async () => {
  const { createBookingConciergeAgent } = await import('../src/modules/chat/agent/agent.factory.js');
  const agent = await createBookingConciergeAgent({ useOllama: false, tools: [] });
  assert.equal(agent.provider, 'nvidia');
  assert.equal(agent.modelName, 'deepseek-ai/deepseek-v4.1-flash');
});
