import { bookingSessionService } from '../booking-sessions/booking-session.service.js';
import { contextBuilder } from '../context/context.builder.js';
import { memoryExtractor } from '../memory/memory.extractor.js';
import { ConversationSummaryService } from '../memory/memory.summary.js';
import type { MessageRepositoryPort, SummarizableMessage } from '../memory/memory.types.js';
import { streamAgentExecution } from './agent/stream-handler.js';
import { reserveBudget, settleBudget } from './budget/budget.service.js';
import { chatConversationService } from './chat-conversation.service.js';
import { ChatService } from './chat.service.js';
import { conversationSummaryRepository } from './conversation-summary.repository.js';
import type { ChatMessage } from './conversation.types.js';
import { messageRepository } from './message.repository.js';

const asString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Narrows the free-form `bookingSummary` jsonb to the fields the summary cares about. */
const toSummarizable = (message: ChatMessage): SummarizableMessage => {
  const { bookingSummary } = message;
  const movieTitle = asString(bookingSummary?.movieTitle);
  const showTime = asString(bookingSummary?.showTime);
  const seats = Array.isArray(bookingSummary?.seats) ? bookingSummary.seats.map(String) : undefined;
  return {
    _id: message.id,
    content: message.content,
    bookingSummary: bookingSummary
      ? {
          ...(movieTitle ? { movieTitle } : {}),
          ...(showTime ? { showTime } : {}),
          ...(seats ? { seats } : {}),
        }
      : null,
  };
};

/** The summary service reads messages through this port (`_id` naming, narrowed booking summary). */
const summaryMessageRepo: MessageRepositoryPort = {
  async getMessagesAfter(conversationId, afterMessageId, limit) {
    const messages = await messageRepository.getMessagesAfter(conversationId, afterMessageId, limit);
    return messages.map(toSummarizable);
  },
};

/** Default summary service: the summary service takes both repositories by injection. */
export const conversationSummaryService = new ConversationSummaryService({
  summaryRepo: conversationSummaryRepository,
  msgRepo: summaryMessageRepo,
});

/** The production wiring of the chat module. */
export const chatService = new ChatService({
  conversations: chatConversationService,
  bookingSessions: bookingSessionService,
  contextBuilder,
  runAgent: streamAgentExecution,
  memoryExtractor,
  summaries: conversationSummaryService,
  budget: { reserve: reserveBudget, settle: settleBudget },
});
