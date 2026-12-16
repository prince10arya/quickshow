import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';

export interface LearningSettings {
  /** False when the user switched learning from behaviour off. Explicit preferences are never affected. */
  implicitLearning: boolean;
  /** When the user last reset or deleted their history. Bookings confirmed before this are not learned from. */
  evidenceClearedAt: Date | null;
}

export const DEFAULT_LEARNING_SETTINGS: LearningSettings = { implicitLearning: true, evidenceClearedAt: null };

export const learningSettingsRepository = {
  /** The user's settings, or the defaults when they never changed any. */
  async get(userId: string, executor: DbExecutor = db): Promise<LearningSettings> {
    if (!isUuid(userId)) return DEFAULT_LEARNING_SETTINGS;
    const result = await executor.execute<{ implicitLearning: boolean; evidenceClearedAt: string | Date | null }>(sql`
      SELECT implicit_learning AS "implicitLearning", evidence_cleared_at AS "evidenceClearedAt"
      FROM user_learning_settings WHERE user_id = ${userId}::uuid
    `);
    const row = result.rows[0];
    return row
      ? { implicitLearning: row.implicitLearning, evidenceClearedAt: row.evidenceClearedAt ? toDate(row.evidenceClearedAt) : null }
      : DEFAULT_LEARNING_SETTINGS;
  },

  async setImplicitLearning(userId: string, enabled: boolean, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      INSERT INTO user_learning_settings (user_id, implicit_learning) VALUES (${userId}::uuid, ${enabled})
      ON CONFLICT (user_id) DO UPDATE SET implicit_learning = EXCLUDED.implicit_learning, updated_at = now()
    `);
  },

  async markCleared(userId: string, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      INSERT INTO user_learning_settings (user_id, evidence_cleared_at) VALUES (${userId}::uuid, now())
      ON CONFLICT (user_id) DO UPDATE SET evidence_cleared_at = now(), updated_at = now()
    `);
  },
};
