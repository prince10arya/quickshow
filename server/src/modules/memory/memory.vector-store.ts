import { logger } from '../../config/logger.js';
import { memoryRepository } from './memory.repository.js';
import {
  EMBEDDING_DIMENSIONS,
  type MemoryRepositoryPort,
  type MemoryVectorStorePort,
  type ScoredMemory,
} from './memory.types.js';

export interface MemorySearchParams {
  userId: string;
  embedding?: readonly number[] | null;
  limit?: number;
}

interface VectorSearchRepository extends MemoryRepositoryPort {
  searchByEmbedding(userId: string, embedding: readonly number[], limit?: number): Promise<ScoredMemory[]>;
}

/**
 * pgvector-backed semantic memory search (replaces the Atlas `$vectorSearch` store).
 * Embeddings are optional: no code in the app generates them yet, so rows usually have `embedding = NULL` and only
 * the fallback (important-then-recent) ordering is exercised.
 */
export class MemoryVectorStore implements MemoryVectorStorePort {
  constructor(private readonly repo: VectorSearchRepository = memoryRepository) {}

  /**
   * Search vector memories strictly scoped to a userId (semantic memory must always be scoped to the current user).
   * Falls back to the user-scoped importance/recency listing when there is no usable query embedding or the search fails.
   */
  async search({ userId, embedding, limit = 5 }: MemorySearchParams): Promise<ScoredMemory[]> {
    if (!userId) return [];
    if (!embedding || embedding.length === 0) {
      return this.repo.findByUser(userId, { limit });
    }
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      logger.warn(
        `[MemoryVectorStore] query embedding has ${embedding.length} dimensions, expected ${EMBEDDING_DIMENSIONS}; falling back to user-scoped search.`
      );
      return this.repo.findByUser(userId, { limit });
    }

    try {
      return await this.repo.searchByEmbedding(userId, embedding, limit);
    } catch (error) {
      logger.warn(
        `[MemoryVectorStore] vector search unavailable (${error instanceof Error ? error.message : String(error)}), falling back to user-scoped search.`
      );
      return this.repo.findByUser(userId, { limit });
    }
  }
}

export const memoryVectorStore = new MemoryVectorStore();
