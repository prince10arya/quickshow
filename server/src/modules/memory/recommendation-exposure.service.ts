import { recommendationEventRepository } from './recommendation-event.repository.js';
import type { RecommendationEventRepositoryPort, RecordRecommendationInput } from './preference-learning.types.js';

/**
 * Records what the assistant offered (and what else was available) so later choices can be compared with it.
 * The agent layer talks to this service, never to the repository, so it stays free of database access.
 */
export class RecommendationExposureService implements RecommendationEventRepositoryPort {
  constructor(private readonly repo: RecommendationEventRepositoryPort = recommendationEventRepository) {}

  record(input: RecordRecommendationInput) {
    return this.repo.record(input);
  }
}

export const recommendationExposureService = new RecommendationExposureService();
