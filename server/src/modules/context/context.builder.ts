import { logger } from '../../config/logger.js';
import { trace } from '../../config/agent-trace.js';
import { bookingSessionRepository } from '../booking-sessions/booking-session.repository.js';
import { conversationSummaryRepository } from '../chat/conversation-summary.repository.js';
import { messageRepository } from '../chat/message.repository.js';
import { MemoryRetriever, memoryRetriever } from '../memory/memory.retriever.js';
import { userPreferenceRepository } from '../memory/user-preference.repository.js';
import { contextRepository } from './context.repository.js';
import { INTENT_TYPES, type AgentContext, type IntentType, type PastBooking } from './context.types.js';

/** The repository surfaces the builder needs (tests inject fakes). */
export interface ContextBuilderDeps {
  messageRepo?: Pick<typeof messageRepository, 'getRecentMessages'>;
  summaryRepo?: Pick<typeof conversationSummaryRepository, 'getSummary'>;
  bookingRepo?: Pick<typeof bookingSessionRepository, 'findActiveByConversation'>;
  preferenceRepo?: Pick<typeof userPreferenceRepository, 'getUserPreferences'>;
  retriever?: Pick<MemoryRetriever, 'retrieve'>;
  pastBookingsRepo?: Pick<typeof contextRepository, 'findRecentPaidBookings'>;
}

export interface BuildContextParams {
  userId: string | null;
  conversationId: string;
  userMessage: string;
}

const shortUser = (userId: string | null): string => (userId ? `user:${userId.slice(-6)}` : 'guest');

export class ContextBuilder {
  private readonly messageRepo: NonNullable<ContextBuilderDeps['messageRepo']>;
  private readonly summaryRepo: NonNullable<ContextBuilderDeps['summaryRepo']>;
  private readonly bookingRepo: NonNullable<ContextBuilderDeps['bookingRepo']>;
  private readonly preferenceRepo: NonNullable<ContextBuilderDeps['preferenceRepo']>;
  private readonly retriever: NonNullable<ContextBuilderDeps['retriever']>;
  private readonly pastBookingsRepo: NonNullable<ContextBuilderDeps['pastBookingsRepo']>;

  constructor({
    messageRepo = messageRepository,
    summaryRepo = conversationSummaryRepository,
    bookingRepo = bookingSessionRepository,
    preferenceRepo = userPreferenceRepository,
    retriever = memoryRetriever,
    pastBookingsRepo = contextRepository,
  }: ContextBuilderDeps = {}) {
    this.messageRepo = messageRepo;
    this.summaryRepo = summaryRepo;
    this.bookingRepo = bookingRepo;
    this.preferenceRepo = preferenceRepo;
    this.retriever = retriever;
    this.pastBookingsRepo = pastBookingsRepo;
  }

  /** Classifies the user message for intent-aware memory retrieval. */
  classifyIntent(userMessage = ''): IntentType {
    const text = userMessage.toLowerCase();

    if (/\b(book|seat|seats|reserve|hold|ticket|tickets|confirm|pay)\b/.test(text)) {
      return INTENT_TYPES.BOOKING_ACTION;
    }
    if (/\b(recommend|suggest|what to watch|good movie|favorite|prefer)\b/.test(text)) {
      return INTENT_TYPES.RECOMMENDATION;
    }
    if (/\b(past|history|last week|my bookings|previous|watched)\b/.test(text)) {
      return INTENT_TYPES.HISTORY;
    }
    if (/\b(earlier|you mentioned|that one|which movie|before)\b/.test(text)) {
      return INTENT_TYPES.CONVERSATION_REFERENCE;
    }

    return INTENT_TYPES.GENERAL;
  }

  /** The user's last paid bookings, only for history/recommendation intents. Never throws. */
  async getRelevantBookings({ userId, intent }: { userId: string | null; intent: IntentType }): Promise<PastBooking[]> {
    if (!userId) return [];
    if (intent !== INTENT_TYPES.HISTORY && intent !== INTENT_TYPES.RECOMMENDATION) return [];

    try {
      return await this.pastBookingsRepo.findRecentPaidBookings(userId, 3);
    } catch (error) {
      logger.warn(
        `[ContextBuilder] Past bookings retrieval failed: ${error instanceof Error ? error.message : String(error)}`
      );
      return [];
    }
  }

  /** Assembles the AgentContext, loading independent parts concurrently. */
  async build({ userId, conversationId, userMessage }: BuildContextParams): Promise<AgentContext> {
    const start = Date.now();
    const intent = this.classifyIntent(userMessage);

    logger.info(
      `[Server:Context] context_build_started | conv: ${conversationId || 'none'} | user: ${shortUser(userId)} | intent: ${intent}`
    );

    const [recentMessages, summary, bookingState, userPreferences] = await Promise.all([
      this.messageRepo.getRecentMessages(conversationId, { limit: 20 }),
      this.summaryRepo.getSummary(conversationId),
      this.bookingRepo.findActiveByConversation(conversationId),
      userId ? this.preferenceRepo.getUserPreferences(userId) : Promise.resolve([]),
    ]);

    const [relevantMemories, recentBookings] = await Promise.all([
      userId
        ? this.retriever.retrieve({ userId, query: userMessage, intent, bookingState })
        : Promise.resolve([]),
      this.getRelevantBookings({ userId, intent }),
    ]);

    const contextBuilderMs = Date.now() - start;

    logger.info(
      `[Server:Context] context_build_completed in ${contextBuilderMs}ms | intent: ${intent} | msgs: ${recentMessages.length} | summary: ${summary ? 'yes' : 'none'} | booking: ${bookingState?.status ?? 'none'} | prefs: ${userPreferences.length} | memories: ${relevantMemories.length} | bookings: ${recentBookings.length}`
    );

    trace('Context', 'built', {
      intent,
      message: userMessage,
      savedPreferences: userPreferences.map(({ key, value, polarity }) => ({ key, value, polarity })),
      booking: bookingState && {
        status: bookingState.status,
        movieId: bookingState.movieId,
        showId: bookingState.showId,
        slots: bookingState.slots,
        temporaryPreferences: bookingState.temporaryPreferences,
      },
      summary: summary?.summary ?? null,
      recentMessages: recentMessages.length,
      recentBookings: recentBookings.length,
    });

    return {
      recentMessages,
      conversationSummary: summary?.summary || null,
      bookingState,
      userPreferences,
      relevantMemories,
      recentBookings,
      contextBuilderMs,
    };
  }
}

export const contextBuilder = new ContextBuilder();
