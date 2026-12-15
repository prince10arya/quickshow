import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import {
  upsertPreferenceSchema,
  type DataSource,
  type JsonValue,
  type UpsertPreferenceInput,
  type UserPreference,
} from './memory.types.js';

type PreferenceRow = {
  _id: string;
  userId: string;
  key: string;
  value: JsonValue;
  source: DataSource;
  confidence: number;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const PREFERENCE_COLUMNS = sql.raw(`
  id AS "_id", user_id AS "userId", key, value, source, confidence,
  created_at AS "createdAt", updated_at AS "updatedAt"`);

const toPreference = (row: PreferenceRow): UserPreference => ({
  ...row,
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

export const userPreferenceRepository = {
  /** All preferences for a user, ordered by key. */
  async getUserPreferences(userId: string, executor: DbExecutor = db): Promise<UserPreference[]> {
    if (!userId) return [];
    const result = await executor.execute<PreferenceRow>(sql`
      SELECT ${PREFERENCE_COLUMNS} FROM user_preferences
      WHERE user_id = ${userId}::uuid
      ORDER BY key ASC
    `);
    return result.rows.map(toPreference);
  },

  async getPreference(userId: string, key: string, executor: DbExecutor = db): Promise<UserPreference | null> {
    if (!userId || !key) return null;
    const result = await executor.execute<PreferenceRow>(sql`
      SELECT ${PREFERENCE_COLUMNS} FROM user_preferences
      WHERE user_id = ${userId}::uuid AND key = ${key}
    `);
    return result.rows[0] ? toPreference(result.rows[0]) : null;
  },

  /**
   * Upsert on (user_id, key). Rule: explicit user statements take precedence over inferred ones, so an inferred value never
   * overwrites an explicit one (the existing row is returned unchanged). Returns null when userId/key are empty.
   */
  async upsertPreference(input: UpsertPreferenceInput, executor: DbExecutor = db): Promise<UserPreference | null> {
    if (!input.userId || !input.key) return null;
    const parsed = upsertPreferenceSchema.safeParse(input);
    if (!parsed.success) throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid preference' });
    const p = parsed.data;

    const result = await executor.execute<PreferenceRow>(sql`
      INSERT INTO user_preferences (user_id, key, value, source, confidence)
      VALUES (${p.userId}::uuid, ${p.key}, ${JSON.stringify(p.value)}::jsonb, ${p.source}::data_source, ${p.confidence})
      ON CONFLICT (user_id, key) DO UPDATE SET
        value = EXCLUDED.value,
        source = EXCLUDED.source,
        confidence = EXCLUDED.confidence,
        updated_at = now()
      WHERE NOT (user_preferences.source = 'explicit' AND EXCLUDED.source = 'inferred')
      RETURNING ${PREFERENCE_COLUMNS}
    `);
    if (result.rows[0]) return toPreference(result.rows[0]);
    // The conflict guard skipped the update: keep and return the explicit preference.
    return userPreferenceRepository.getPreference(p.userId, p.key, executor);
  },

  async deletePreference(userId: string, key: string, executor: DbExecutor = db): Promise<boolean> {
    if (!userId || !key) return false;
    const result = await executor.execute(sql`
      DELETE FROM user_preferences WHERE user_id = ${userId}::uuid AND key = ${key}
    `);
    return (result.rowCount ?? 0) > 0;
  },
};

export type UserPreferenceRepository = typeof userPreferenceRepository;
