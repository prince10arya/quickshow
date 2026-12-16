import { logger } from '../../config/logger.js';
import { trace } from '../../config/agent-trace.js';
import { memoryRepository } from './memory.repository.js';
import { memoryVectorStore } from './memory.vector-store.js';
import {
  INTENT_TYPES,
  type IntentType,
  type Memory,
  type MemoryRepositoryPort,
  type MemoryVectorStorePort,
} from './memory.types.js';

export interface RetrieveMemoriesParams {
  userId: string;
  query?: string | null;
  intent?: IntentType;
  /** Accepted for call-compatibility with the context builder; not used for retrieval. */
  bookingState?: unknown;
  limit?: number;
  /** Optional query embedding. When given (and intent is not a booking action) pgvector similarity search is used. */
  embedding?: readonly number[] | null;
}

const shortUser = (userId: string) => `user:${userId.slice(-6)}`;

export class MemoryRetriever {
  constructor(
    private readonly vectorStore: MemoryVectorStorePort | null = memoryVectorStore,
    private readonly repo: MemoryRepositoryPort = memoryRepository
  ) {}

  /**
   * Retrieve relevant memories based on intent and query: intent-aware retrieval with strict user isolation.
   * Failure handling: never throws, returns an empty array so the chat continues without memories.
   */
  async retrieve({
    userId,
    query,
    intent = INTENT_TYPES.GENERAL,
    limit = 5,
    embedding = null,
  }: RetrieveMemoriesParams): Promise<Memory[]> {
    if (!userId) return [];

    const start = Date.now();
    const queryPreview = query ? `"${query.slice(0, 40)}${query.length > 40 ? '...' : ''}"` : 'empty';
    logger.info(
      `[Server:Memory] memory_retrieval_started | user: ${shortUser(userId)} | intent: ${intent} | query: ${queryPreview}`
    );

    // Pure transactional booking actions ("book 2 seats", "seat G10") do not need semantic memory.
    if (intent === INTENT_TYPES.BOOKING_ACTION) {
      logger.info(`[Server:Memory] memory_retrieval_completed in ${Date.now() - start}ms | skipped (intent: booking_action)`);
      return [];
    }

    try {
      let results: Memory[] = [];

      if (embedding && embedding.length > 0 && this.vectorStore) {
        results = await this.vectorStore.search({ userId, embedding, limit });
      } else if (intent === INTENT_TYPES.RECOMMENDATION) {
        // Recommendation: prioritise a keyword match, then fall back to the most important memories.
        const keywords = (query ?? '')
          .toLowerCase()
          .replace(/[^\w\s]/g, '')
          .split(/\s+/)
          .filter((word) => word.length > 3);

        const [firstKeyword] = keywords;
        if (firstKeyword) {
          results = await this.repo.searchByKeyword(userId, firstKeyword, limit);
        }
        if (results.length === 0) {
          results = await this.repo.findByUser(userId, { limit });
        }
      } else {
        results = await this.repo.findByUser(userId, { limit });
      }

      logger.info(
        `[Server:Memory] memory_retrieval_completed in ${Date.now() - start}ms | retrieved: ${results.length} memories`
      );
      trace('Memory', 'retrieved', results.map(({ type, content, importance, source }) => ({ type, content, importance, source })));
      return results;
    } catch (error) {
      logger.warn(
        `[Server:Memory] memory_retrieval_failed: ${error instanceof Error ? error.message : String(error)}. Continuing without memories.`
      );
      return [];
    }
  }
}

export const memoryRetriever = new MemoryRetriever();
