import { sql } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { learningSettingsRepository, type LearningSettings } from './learning-settings.repository.js';
import { preferenceEventRepository } from './preference-event.repository.js';
import { preferenceLearningService, type PreferenceLearningService } from './preference-learning.service.js';
import { recommendationEventRepository } from './recommendation-event.repository.js';
import { userPreferenceRepository } from './user-preference.repository.js';

export interface EraseResult {
  preferencesRemoved: number;
  eventsRemoved: number;
  recommendationsRemoved: number;
}

/** The user's control over learning from behaviour. Everything is scoped to one user and never touches what they stated. */
export class LearningPrivacyService {
  constructor(private readonly learner: Pick<PreferenceLearningService, 'recalculate'> = preferenceLearningService) {}

  getSettings(userId: string): Promise<LearningSettings> {
    return learningSettingsRepository.get(userId);
  }

  /** Off: inferred preferences stop applying at once and nothing new is recorded. On: they are rebuilt from the kept evidence. */
  async setImplicitLearning(userId: string, enabled: boolean): Promise<LearningSettings> {
    await learningSettingsRepository.setImplicitLearning(userId, enabled);
    await this.learner.recalculate(userId);
    logger.info(`[Server:Memory] implicit_learning_${enabled ? 'enabled' : 'disabled'} | user:${userId.slice(-6)}`);
    return learningSettingsRepository.get(userId);
  }

  /** Forgets everything learned from behaviour. What the user said stays. Bookings made so far are not learned from again. */
  resetInferred(userId: string): Promise<EraseResult> {
    return this.erase(userId, 'behaviour');
  }

  /** Forgets everything learned and every record of how: behaviour, recommendations and the history of statements. Saved explicit preferences stay. */
  deleteHistory(userId: string): Promise<EraseResult> {
    return this.erase(userId, 'all');
  }

  private erase(userId: string, scope: 'behaviour' | 'all'): Promise<EraseResult> {
    return db.transaction(async (tx) => {
      // The same lock the recalculation takes, so a run in flight cannot write the rows back.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`preference-learning:${userId}`}))`);
      const result: EraseResult = {
        preferencesRemoved: await userPreferenceRepository.deleteInferred(userId, tx),
        eventsRemoved: await preferenceEventRepository.deleteForUser(userId, scope, tx),
        recommendationsRemoved: scope === 'all' ? await recommendationEventRepository.deleteForUser(userId, tx) : 0,
      };
      await learningSettingsRepository.markCleared(userId, tx);
      logger.info(`[Server:Memory] learning_erased | user:${userId.slice(-6)} | scope: ${scope} | ${JSON.stringify(result)}`);
      return result;
    });
  }
}

export const learningPrivacyService = new LearningPrivacyService();
