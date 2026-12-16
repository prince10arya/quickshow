import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import {
  learningConfigSchema,
  type EvidenceWeights,
  type PreferenceLearningConfig,
} from './preference-learning.types.js';

/**
 * Initial values. They are starting points that need validating against real booking behaviour, not tuned constants.
 * The active row of `preference_learning_config` overrides all of them. `explicit_permanent` is stored as 1 because the
 * scorer never weighs it: an explicit statement is applied directly.
 */
export const DEFAULT_EVIDENCE_WEIGHTS: Readonly<EvidenceWeights> = {
  explicit_permanent: 1,
  independent_selection: 0.8,
  recommendation_modified: 0.7,
  explicit_rejection: 0.6,
  recommendation_accepted: 0.2,
  search_behavior: 0.1,
  system_selection: 0,
  temporary_preference: 0,
  booking_for_other: 0,
};

export const DEFAULT_LEARNING_CONFIG: Readonly<PreferenceLearningConfig> = {
  version: null,
  evidenceWeights: DEFAULT_EVIDENCE_WEIGHTS,
  confidenceThresholds: { activate: 0.85, candidate: 0.65, insufficient: 0.4, priorAlpha: 1, priorBeta: 1 },
  minIndependentObservations: 3,
  minEffectiveWeight: 2,
  halfLifeDays: 90,
};

type ConfigRow = {
  version: number;
  evidenceWeights: unknown;
  confidenceThresholds: unknown;
  minIndependentObservations: number;
  minEffectiveWeight: number;
  halfLifeDays: number;
};

export const preferenceLearningConfigRepository = {
  /** The active configuration row, or null when none is active or the stored row is invalid. */
  async getActive(executor: DbExecutor = db): Promise<PreferenceLearningConfig | null> {
    const result = await executor.execute<ConfigRow>(sql`
      SELECT version, evidence_weights AS "evidenceWeights", confidence_thresholds AS "confidenceThresholds",
             min_independent_observations AS "minIndependentObservations", min_effective_weight AS "minEffectiveWeight",
             half_life_days AS "halfLifeDays"
      FROM preference_learning_config
      WHERE is_active
      LIMIT 1
    `);
    const row = result.rows[0];
    if (!row) return null;

    const parsed = learningConfigSchema.safeParse(row);
    if (!parsed.success) {
      logger.warn(
        `[Server:Memory] learning_config_invalid | version: ${row.version} | ${parsed.error.issues[0]?.message ?? 'unknown'}. Using defaults.`
      );
      return null;
    }
    return { ...parsed.data, version: row.version };
  },
};

/** The configuration to learn with. Never throws: any failure falls back to the built-in defaults. */
export const loadLearningConfig = async (
  repo: Pick<typeof preferenceLearningConfigRepository, 'getActive'> = preferenceLearningConfigRepository
): Promise<PreferenceLearningConfig> => {
  try {
    return (await repo.getActive()) ?? DEFAULT_LEARNING_CONFIG;
  } catch (error) {
    logger.warn(
      `[Server:Memory] learning_config_load_failed: ${error instanceof Error ? error.message : String(error)}. Using defaults.`
    );
    return DEFAULT_LEARNING_CONFIG;
  }
};
