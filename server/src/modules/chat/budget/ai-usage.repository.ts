import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../../config/db.js';
import { toNumber } from '../../../utils/pg-values.js';

const round6 = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

export const aiUsageRepository = {
  /**
   * Atomically adds `amountUsd` to the month's spend, but only when `spent + amount <= budget`.
   * Creates the month row on first use. Returns false (nothing written) when the budget would be exceeded.
   */
  async tryReserve(month: string, amountUsd: number, budgetUsd: number, executor: DbExecutor = db): Promise<boolean> {
    const amount = round6(amountUsd);
    const budget = round6(budgetUsd);
    if (amount > budget) return false; // first-insert path has no WHERE guard
    const result = await executor.execute<{ month: string }>(sql`
      INSERT INTO ai_usage (month, spent_usd)
      VALUES (${month}, ${amount}::numeric)
      ON CONFLICT (month) DO UPDATE
        SET spent_usd = ai_usage.spent_usd + EXCLUDED.spent_usd, updated_at = now()
        WHERE ai_usage.spent_usd + EXCLUDED.spent_usd <= ${budget}::numeric
      RETURNING month
    `);
    return result.rows.length > 0;
  },

  /** Gives `amountUsd` back (never below 0). No-op for an unknown month. */
  async refund(month: string, amountUsd: number, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      UPDATE ai_usage
      SET spent_usd = GREATEST(0, spent_usd - ${round6(amountUsd)}::numeric), updated_at = now()
      WHERE month = ${month}
    `);
  },

  async getSpentUsd(month: string, executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ spentUsd: string }>(sql`
      SELECT spent_usd AS "spentUsd" FROM ai_usage WHERE month = ${month}
    `);
    const row = result.rows[0];
    return row ? toNumber(row.spentUsd) : 0;
  },
};
