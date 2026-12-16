import { sql, type SQL } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import { toDate } from '../../utils/pg-values.js';
import { isUuid } from '../../utils/uuid.js';
import {
  upsertPreferenceSchema,
  type DataSource,
  type JsonValue,
  type UpsertPreferenceInput,
  type UserPreference,
} from './memory.types.js';
import type { PreferencePolarity, PreferenceStatus } from './preference-learning.types.js';

type PreferenceRow = {
  _id: string;
  userId: string;
  key: string;
  value: JsonValue;
  polarity: PreferencePolarity;
  source: DataSource;
  confidence: number;
  status: PreferenceStatus;
  positiveEvidence: number;
  negativeEvidence: number;
  independentCount: number;
  lastObservedAt: string | Date | null;
  lastConfirmedAt: string | Date | null;
  lastCalculatedAt: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const PREFERENCE_COLUMNS = sql.raw(`
  id AS "_id", user_id AS "userId", key, value, polarity, source, confidence, status,
  positive_evidence AS "positiveEvidence", negative_evidence AS "negativeEvidence", independent_count AS "independentCount",
  last_observed_at AS "lastObservedAt", last_confirmed_at AS "lastConfirmedAt", last_calculated_at AS "lastCalculatedAt",
  created_at AS "createdAt", updated_at AS "updatedAt"`);

const optionalDate = (value: string | Date | null): Date | null => (value === null ? null : toDate(value));

const toPreference = (row: PreferenceRow): UserPreference => ({
  ...row,
  lastObservedAt: optionalDate(row.lastObservedAt),
  lastConfirmedAt: optionalDate(row.lastConfirmedAt),
  lastCalculatedAt: optionalDate(row.lastCalculatedAt),
  createdAt: toDate(row.createdAt),
  updatedAt: toDate(row.updatedAt),
});

/**
 * Keys that can hold several positive values at once. Every other key has one current value: a new value
 * retires the old one (status `inactive`, history kept).
 */
export const MULTI_VALUED_PREFERENCE_KEYS: ReadonlySet<string> = new Set(['preferred_genre', 'preferred_time']);

export interface GetPreferencesOptions {
  /** Also return `inactive`, `rejected` and `candidate` rows (for the user's own view and for recalculation). */
  includeAll?: boolean;
}

export const userPreferenceRepository = {
  /** A user's applied (`active`) preferences, ordered by key. `includeAll` lifts the status filter. */
  async getUserPreferences(
    userId: string,
    { includeAll = false }: GetPreferencesOptions = {},
    executor: DbExecutor = db
  ): Promise<UserPreference[]> {
    if (!userId) return [];
    const result = await executor.execute<PreferenceRow>(sql`
      SELECT ${PREFERENCE_COLUMNS} FROM user_preferences
      WHERE user_id = ${userId}::uuid ${includeAll ? sql`` : sql`AND status = 'active'`}
      ORDER BY key ASC, polarity ASC, updated_at DESC
    `);
    return result.rows.map(toPreference);
  },

  /** The current applied value of a key: the newest active positive row, else the newest active row. */
  async getPreference(userId: string, key: string, executor: DbExecutor = db): Promise<UserPreference | null> {
    if (!userId || !key) return null;
    const result = await executor.execute<PreferenceRow>(sql`
      SELECT ${PREFERENCE_COLUMNS} FROM user_preferences
      WHERE user_id = ${userId}::uuid AND key = ${key} AND status = 'active'
      ORDER BY (polarity = 'positive') DESC, updated_at DESC
      LIMIT 1
    `);
    return result.rows[0] ? toPreference(result.rows[0]) : null;
  },

  /**
   * Upsert on (user_id, key, value, polarity).
   * - An inferred value never replaces an explicit one for the same single-valued key (the explicit row is returned).
   * - For a single-valued key an active positive value retires the other active positive values, in the same statement.
   * - An explicit statement retires the opposite-polarity row for the same value ("I love X" then "I don't like X").
   * Returns null when userId/key are empty.
   */
  async upsertPreference(input: UpsertPreferenceInput, executor: DbExecutor = db): Promise<UserPreference | null> {
    if (!input.userId || !input.key) return null;
    const parsed = upsertPreferenceSchema.safeParse(input);
    if (!parsed.success) throw ApiError.of('VALIDATION_FAILED', { message: parsed.error.issues[0]?.message ?? 'Invalid preference' });
    const p = parsed.data;
    const value = JSON.stringify(p.value);
    const singleValued = !MULTI_VALUED_PREFERENCE_KEYS.has(p.key);

    if (p.source === 'inferred' && singleValued) {
      const current = await userPreferenceRepository.getPreference(p.userId, p.key, executor);
      if (current?.source === 'explicit') return current;
    }

    const retireOthers: SQL =
      singleValued && p.polarity === 'positive' && p.status === 'active'
        ? sql`retired_values AS (
            UPDATE user_preferences SET status = 'inactive', updated_at = now()
            WHERE user_id = ${p.userId}::uuid AND key = ${p.key} AND polarity = 'positive'
              AND status = 'active' AND value <> ${value}::jsonb
            RETURNING id
          ),`
        : sql``;
    const retireOpposite: SQL =
      p.source === 'explicit'
        ? sql`retired_opposites AS (
            UPDATE user_preferences SET status = 'inactive', updated_at = now()
            WHERE user_id = ${p.userId}::uuid AND key = ${p.key} AND value = ${value}::jsonb
              AND polarity <> ${p.polarity}::preference_polarity AND status = 'active'
            RETURNING id
          ),`
        : sql``;

    const result = await executor.execute<PreferenceRow>(sql`
      WITH ${retireOthers} ${retireOpposite} upserted AS (
        INSERT INTO user_preferences (
          user_id, key, value, polarity, source, confidence, status, last_observed_at, last_confirmed_at
        )
        VALUES (
          ${p.userId}::uuid, ${p.key}, ${value}::jsonb, ${p.polarity}::preference_polarity, ${p.source}::data_source,
          ${p.confidence}, ${p.status}::preference_status, now(), ${p.source === 'explicit' ? sql`now()` : sql`NULL`}
        )
        ON CONFLICT (user_id, key, value, polarity) DO UPDATE SET
          source = EXCLUDED.source,
          confidence = EXCLUDED.confidence,
          status = EXCLUDED.status,
          last_observed_at = now(),
          last_confirmed_at = CASE WHEN EXCLUDED.source = 'explicit' THEN now() ELSE user_preferences.last_confirmed_at END,
          updated_at = now()
        WHERE NOT (user_preferences.source = 'explicit' AND EXCLUDED.source = 'inferred')
        RETURNING ${PREFERENCE_COLUMNS}
      )
      SELECT * FROM upserted
    `);
    if (result.rows[0]) return toPreference(result.rows[0]);

    // The conflict guard skipped the update: return the explicit row that is already stored.
    const existing = await executor.execute<PreferenceRow>(sql`
      SELECT ${PREFERENCE_COLUMNS} FROM user_preferences
      WHERE user_id = ${p.userId}::uuid AND key = ${p.key} AND value = ${value}::jsonb AND polarity = ${p.polarity}::preference_polarity
    `);
    return existing.rows[0] ? toPreference(existing.rows[0]) : null;
  },

  /**
   * Writes the result of a learning calculation for one inferred value: score, status and the evidence behind it.
   * Never touches an explicit row, and never revives one the user rejected.
   */
  async applyLearning(
    userId: string,
    key: string,
    value: string,
    result: {
      confidence: number;
      status: Extract<PreferenceStatus, 'active' | 'candidate' | 'inactive'>;
      positiveEvidence: number;
      negativeEvidence: number;
      independentCount: number;
      lastObservedAt: Date | null;
    },
    executor: DbExecutor = db
  ): Promise<UserPreference | null> {
    if (!userId || !key) return null;
    const json = JSON.stringify(value);
    const res = await executor.execute<PreferenceRow>(sql`
      INSERT INTO user_preferences (
        user_id, key, value, polarity, source, confidence, status, positive_evidence, negative_evidence,
        independent_count, last_observed_at, last_calculated_at
      )
      VALUES (
        ${userId}::uuid, ${key}, ${json}::jsonb, 'positive', 'inferred', ${result.confidence}, ${result.status}::preference_status,
        ${result.positiveEvidence}, ${result.negativeEvidence}, ${result.independentCount}, ${result.lastObservedAt}, now()
      )
      ON CONFLICT (user_id, key, value, polarity) DO UPDATE SET
        confidence = EXCLUDED.confidence,
        status = CASE WHEN user_preferences.status = 'rejected' THEN 'rejected'::preference_status ELSE EXCLUDED.status END,
        positive_evidence = EXCLUDED.positive_evidence,
        negative_evidence = EXCLUDED.negative_evidence,
        independent_count = EXCLUDED.independent_count,
        last_observed_at = EXCLUDED.last_observed_at,
        last_calculated_at = now(),
        updated_at = now()
      WHERE user_preferences.source <> 'explicit'
      RETURNING ${PREFERENCE_COLUMNS}
    `);
    return res.rows[0] ? toPreference(res.rows[0]) : null;
  },

  /** Users that have at least one inferred preference. The nightly recalculation walks these. */
  async listUsersWithInferred(executor: DbExecutor = db): Promise<string[]> {
    const result = await executor.execute<{ userId: string }>(sql`
      SELECT DISTINCT user_id AS "userId" FROM user_preferences WHERE source = 'inferred' AND status IN ('active', 'candidate')
    `);
    return result.rows.map((row) => row.userId);
  },

  /** Deletes everything the system inferred. What the user stated is kept. Returns the number of rows deleted. */
  async deleteInferred(userId: string, executor: DbExecutor = db): Promise<number> {
    if (!userId) return 0;
    const result = await executor.execute(sql`DELETE FROM user_preferences WHERE user_id = ${userId}::uuid AND source = 'inferred'`);
    return result.rowCount ?? 0;
  },

  /** Deletes one value of a key, whatever its polarity or status (the user's "forget about X"). Returns the rows removed. */
  async deletePreferenceValue(userId: string, key: string, value: string, executor: DbExecutor = db): Promise<UserPreference[]> {
    if (!userId || !key) return [];
    const result = await executor.execute<PreferenceRow>(sql`
      DELETE FROM user_preferences
      WHERE user_id = ${userId}::uuid AND key = ${key} AND value = ${JSON.stringify(value)}::jsonb
      RETURNING ${PREFERENCE_COLUMNS}
    `);
    return result.rows.map(toPreference);
  },

  /** Deletes one of the user's own rows. A row of another user is never touched. Returns the removed row, or null. */
  async deleteById(userId: string, id: string, executor: DbExecutor = db): Promise<UserPreference | null> {
    if (!userId || !isUuid(id)) return null;
    const result = await executor.execute<PreferenceRow>(sql`
      DELETE FROM user_preferences WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
      RETURNING ${PREFERENCE_COLUMNS}
    `);
    return result.rows[0] ? toPreference(result.rows[0]) : null;
  },

  /** Deletes every preference row the user has. Returns the rows removed. */
  async deleteAll(userId: string, executor: DbExecutor = db): Promise<UserPreference[]> {
    if (!userId) return [];
    const result = await executor.execute<PreferenceRow>(sql`
      DELETE FROM user_preferences WHERE user_id = ${userId}::uuid RETURNING ${PREFERENCE_COLUMNS}
    `);
    return result.rows.map(toPreference);
  },

  /** Deletes every row of the key (all values and polarities). */
  async deletePreference(userId: string, key: string, executor: DbExecutor = db): Promise<boolean> {
    if (!userId || !key) return false;
    const result = await executor.execute(sql`
      DELETE FROM user_preferences WHERE user_id = ${userId}::uuid AND key = ${key}
    `);
    return (result.rowCount ?? 0) > 0;
  },
};

export type UserPreferenceRepository = typeof userPreferenceRepository;
