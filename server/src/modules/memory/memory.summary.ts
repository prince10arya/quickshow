import { logger } from '../../config/logger.js';
import type {
  ConversationSummaryRecord,
  ConversationSummaryRepositoryPort,
  MessageRepositoryPort,
} from './memory.types.js';

export const SUMMARY_THRESHOLD = 10;
/** `conversation_summaries.summary` has a CHECK (char_length <= 2000). */
export const SUMMARY_MAX_CHARS = 2000;
const SUMMARIZE_BATCH_SIZE = 50;

export interface ConversationSummaryServiceDeps {
  summaryRepo: ConversationSummaryRepositoryPort;
  msgRepo: MessageRepositoryPort;
}

/**
 * Both repositories are required (dependency injection): the summary repository lives in `modules/chat` and the message
 * repository in the chat module, so this file imports neither. Build the shared instance with
 * `new ConversationSummaryService({ summaryRepo: conversationSummaryRepository, msgRepo: messageRepository })`.
 */
export class ConversationSummaryService {
  private readonly summaryRepo: ConversationSummaryRepositoryPort;
  private readonly msgRepo: MessageRepositoryPort;

  constructor({ summaryRepo, msgRepo }: ConversationSummaryServiceDeps) {
    this.summaryRepo = summaryRepo;
    this.msgRepo = msgRepo;
  }

  /** Whether the conversation has at least SUMMARY_THRESHOLD messages that are not summarized yet. */
  async shouldSummarize(conversationId: string): Promise<boolean> {
    if (!conversationId) return false;

    const existing = await this.summaryRepo.getSummary(conversationId);
    const unsummarized = await this.msgRepo.getMessagesAfter(
      conversationId,
      existing?.summarizedUntilMessageId ?? null,
      SUMMARY_THRESHOLD + 1
    );
    return unsummarized.length >= SUMMARY_THRESHOLD;
  }

  /**
   * Produce a structured summary of the unsummarized messages and persist it. Preserves movies, showtimes and seats
   * that were discussed. Returns null when no summary is needed.
   */
  async summarizeIfNeeded(conversationId: string): Promise<ConversationSummaryRecord | null> {
    if (!conversationId) return null;
    if (!(await this.shouldSummarize(conversationId))) return null;

    const existing = await this.summaryRepo.getSummary(conversationId);
    const messages = await this.msgRepo.getMessagesAfter(
      conversationId,
      existing?.summarizedUntilMessageId ?? null,
      SUMMARIZE_BATCH_SIZE
    );

    const lastMessage = messages.at(-1);
    if (!lastMessage) return existing;

    const points: string[] = [];
    if (existing?.summary) points.push(`Previous context: ${existing.summary}`);

    const movies = new Set<string>();
    const shows = new Set<string>();
    const seats = new Set<string>();

    for (const message of messages) {
      const booking = message.bookingSummary;
      if (booking) {
        if (booking.movieTitle) movies.add(booking.movieTitle);
        if (booking.showTime) shows.add(booking.showTime);
        for (const seat of booking.seats ?? []) seats.add(seat);
      } else {
        // Quick keyword extraction
        const match = /(?:watch|movie|about)\s+([A-Z][a-zA-Z0-9\s:]{2,20})/.exec(message.content ?? '');
        if (match?.[1]) movies.add(match[1].trim());
      }
    }

    if (movies.size > 0) points.push(`Movies discussed: ${[...movies].join(', ')}.`);
    if (shows.size > 0) points.push(`Showtimes considered: ${[...shows].join(', ')}.`);
    if (seats.size > 0) points.push(`Seats discussed: ${[...seats].join(', ')}.`);

    const summaryText = (points.length > 0 ? points.join(' ') : 'User explored movie listings and showtimes.').slice(
      0,
      SUMMARY_MAX_CHARS
    );

    const start = Date.now();
    const updated = await this.summaryRepo.upsertSummary(conversationId, summaryText, lastMessage._id);
    logger.info(
      `[Server:Summary] summary_updated in ${Date.now() - start}ms | conv: ${conversationId} | version: ${updated.version} | chars: ${summaryText.length}`
    );
    return updated;
  }
}
