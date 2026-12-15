import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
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
  repo: (await import('../src/modules/chat/budget/ai-usage.repository.js')).aiUsageRepository,
  budget: await import('../src/modules/chat/budget/budget.service.js'),
  config: (await import('../src/modules/chat/chat.config.js')).CHAT_CONFIG,
});

describe('CHAT_CONFIG', () => {
  it('keeps the legacy defaults', async () => {
    const { config } = await load();
    assert.equal(config.MONTHLY_BUDGET_USD, 10);
    assert.equal(config.REQUEST_RESERVE_USD, 0.01);
    assert.equal(config.INPUT_USD_PER_MILLION, 0.075);
    assert.equal(config.OUTPUT_USD_PER_MILLION, 0.3);
    assert.equal(config.MAX_TICKETS, 5);
    assert.equal(config.MAX_HISTORY, 14);
    assert.equal(config.TEMPERATURE, 0.2);
    assert.equal(config.TIME_ZONE, 'Asia/Kolkata');
  });
});

describe('aiUsageRepository', () => {
  it('tryReserve creates the month row, accumulates, and refuses once the cap would be exceeded', async () => {
    const { repo } = await load();
    assert.equal(await repo.tryReserve('2026-12', 0.4, 1), true);
    assert.equal(await repo.tryReserve('2026-12', 0.4, 1), true);
    assert.equal(await repo.tryReserve('2026-12', 0.4, 1), false); // 1.2 > 1
    assert.equal(await repo.getSpentUsd('2026-12'), 0.8);
    assert.equal(await repo.tryReserve('2026-12', 0.2, 1), true); // exactly at the cap is allowed
    assert.equal(await repo.getSpentUsd('2026-12'), 1);
    assert.equal(await repo.tryReserve('2026-12', 0.000001, 1), false);
  });

  it('refuses a first reservation larger than the whole budget and writes nothing', async () => {
    const { repo } = await load();
    assert.equal(await repo.tryReserve('2026-11', 5, 1), false);
    assert.equal(await repo.getSpentUsd('2026-11'), 0);
  });

  it('is atomic under concurrency: never overspends the budget', async () => {
    const { repo } = await load();
    const results = await Promise.all(Array.from({ length: 20 }, () => repo.tryReserve('2026-10', 0.1, 1)));
    assert.equal(results.filter(Boolean).length, 10);
    assert.equal(await repo.getSpentUsd('2026-10'), 1);
  });

  it('refund subtracts but never goes below zero; unknown months are ignored', async () => {
    const { repo } = await load();
    await repo.tryReserve('2026-09', 0.5, 10);
    await repo.refund('2026-09', 0.2);
    assert.equal(await repo.getSpentUsd('2026-09'), 0.3);
    await repo.refund('2026-09', 99);
    assert.equal(await repo.getSpentUsd('2026-09'), 0);
    await repo.refund('1999-01', 1);
    assert.equal(await repo.getSpentUsd('1999-01'), 0);
  });
});

describe('budget service', () => {
  it('currentMonthKey is YYYY-MM (UTC)', async () => {
    const { budget } = await load();
    assert.equal(budget.currentMonthKey(new Date('2026-12-31T23:59:59Z')), '2026-12');
    assert.match(budget.currentMonthKey(), /^\d{4}-\d{2}$/);
  });

  it('reserveBudget reserves the per-request amount and returns the month', async () => {
    const { budget, repo, config } = await load();
    const month = await budget.reserveBudget();
    assert.equal(month, budget.currentMonthKey());
    assert.equal(await repo.getSpentUsd(month), config.REQUEST_RESERVE_USD);
  });

  it('reserveBudget throws 429 BUDGET_EXCEEDED when the monthly cap is reached', async () => {
    const { budget, repo, config } = await load();
    const month = budget.currentMonthKey();
    await repo.tryReserve(month, config.MONTHLY_BUDGET_USD, config.MONTHLY_BUDGET_USD);
    await assert.rejects(
      () => budget.reserveBudget(),
      (error: { statusCode?: number; code?: string; message?: string }) =>
        error.statusCode === 429 && error.code === 'BUDGET_EXCEEDED' && /monthly usage limit/.test(error.message ?? '')
    );
  });

  it('settleBudget refunds reserve minus actual cost', async () => {
    const { budget, repo, config } = await load();
    const month = await budget.reserveBudget();
    // 10k input + 5k output tokens
    await budget.settleBudget(month, [
      { usage_metadata: { input_tokens: 6000, output_tokens: 2000 } },
      { usage_metadata: { input_tokens: 4000, output_tokens: 3000 } },
      {},
    ]);
    const actual = budget.calculateCostUsd(10000, 5000);
    assert.ok(Math.abs(actual - (10000 / 1e6) * 0.075 - (5000 / 1e6) * 0.3) < 1e-12);
    const spent = await repo.getSpentUsd(month);
    assert.ok(Math.abs(spent - Math.min(config.REQUEST_RESERVE_USD, actual)) < 1e-6, `spent=${spent}`);
  });

  it('settleBudget refunds the whole reservation when no usage is reported, and ignores a missing month', async () => {
    const { budget, repo } = await load();
    const month = await budget.reserveBudget();
    await budget.settleBudget(month, []);
    assert.equal(await repo.getSpentUsd(month), 0);
    await assert.doesNotReject(() => budget.settleBudget(null, []));
  });

  it('settleBudget never charges more than the reservation when actual cost is higher', async () => {
    const { budget, repo, config } = await load();
    const month = await budget.reserveBudget();
    await budget.settleBudget(month, [{ usage_metadata: { input_tokens: 50_000_000, output_tokens: 0 } }]);
    assert.equal(await repo.getSpentUsd(month), config.REQUEST_RESERVE_USD);
  });
});
