import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';
process.env.NVIDIA_API_KEY = ''; // defined-but-empty so dotenv cannot fill it in from a real .env

test('a missing NVIDIA_API_KEY is reported as 503 ASSISTANT_UNAVAILABLE (never reaches the tools service)', async () => {
  const { createBookingConciergeAgent } = await import('../src/modules/chat/agent/agent.factory.js');
  await assert.rejects(
    () => createBookingConciergeAgent({ useOllama: false, tools: [] }),
    (error: { statusCode?: number; code?: string }) =>
      error.statusCode === 503 && error.code === 'ASSISTANT_UNAVAILABLE'
  );
});
