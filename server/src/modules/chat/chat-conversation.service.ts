import { db, type DbExecutor } from '../../config/db.js';
import { CHAT_CONFIG } from './chat.config.js';
import { conversationRepository } from './conversation.repository.js';
import { messageRepository } from './message.repository.js';
import type {
  BookingSummaryPayload,
  ChatHistoryItem,
  ChatMessage,
  ChatWidget,
  ConversationLookup,
  ConversationRecord,
  ConversationView,
  MessageRole,
} from './conversation.types.js';

const MESSAGE_ROLES: readonly MessageRole[] = ['user', 'assistant'];

/** Sanitises client supplied history (`guestHistory`): valid roles and string content, last N, trimmed shape. */
export const cleanHistory = (history: unknown, max: number = CHAT_CONFIG.MAX_HISTORY): ChatHistoryItem[] => {
  if (!Array.isArray(history)) return [];
  return history
    .filter(
      (item): item is { role: MessageRole; content: string } =>
        typeof item === 'object' &&
        item !== null &&
        MESSAGE_ROLES.includes((item as { role?: MessageRole }).role as MessageRole) &&
        typeof (item as { content?: unknown }).content === 'string'
    )
    .slice(-max)
    .map((item) => ({ role: item.role, content: item.content }));
};

export interface StartTurnInput extends ConversationLookup {
  /** Already trimmed/validated user text. */
  message: string;
}

export interface StartTurnResult {
  conversation: ConversationRecord;
  /** History BEFORE the new user message (what `streamBookingAssistant`/`runBookingAssistant` take as `history`). */
  history: ChatHistoryItem[];
  /** The persisted user message (`.id` is the `messageId` for memory extraction). */
  userMessage: ChatMessage;
}

export interface CompleteTurnInput {
  conversationId: string;
  content: string;
  widgets?: readonly ChatWidget[] | null | undefined;
  bookingSummary?: BookingSummaryPayload | null | undefined;
}

export const chatConversationService = {
  /** Existing active conversation matching the lookup, else a fresh one (guests get a user-less conversation). */
  async resolveConversation(lookup: ConversationLookup, executor: DbExecutor = db): Promise<ConversationRecord> {
    const existing = await conversationRepository.findForLookup(lookup, executor);
    return existing ?? conversationRepository.create({ userId: lookup.userId }, executor);
  },

  /** Last `limit` messages as `{ role, content }` pairs, oldest first. */
  async getHistory(
    conversationId: string,
    limit: number = CHAT_CONFIG.MAX_HISTORY,
    executor: DbExecutor = db
  ): Promise<ChatHistoryItem[]> {
    const messages = await messageRepository.getRecentMessages(conversationId, { limit }, executor);
    return messages.map((message) => ({ role: message.role, content: message.content }));
  },

  /**
   * Step 1 of a chat turn: resolve (or create) the conversation, read history, persist the user message.
   * Replaces the controller's `ChatConversation.findOne/create` + `messageRepository.createMessage(user)`.
   */
  async startTurn(input: StartTurnInput): Promise<StartTurnResult> {
    const conversation = await chatConversationService.resolveConversation(input);
    const history = await chatConversationService.getHistory(conversation.id);
    const userMessage = await messageRepository.createMessage({
      conversationId: conversation.id,
      role: 'user',
      content: input.message,
    });
    return { conversation, history, userMessage };
  },

  /**
   * Final step of a chat turn: persist the assistant message and set `conversation.draft` to the booking summary
   * (null clears it), atomically.
   */
  async completeTurn(input: CompleteTurnInput): Promise<ChatMessage> {
    return db.transaction(async (tx) => {
      const assistantMessage = await messageRepository.createMessage(
        {
          conversationId: input.conversationId,
          role: 'assistant',
          content: input.content,
          widgets: input.widgets ?? [],
          bookingSummary: input.bookingSummary ?? null,
        },
        tx
      );
      await conversationRepository.setDraft(input.conversationId, input.bookingSummary ?? null, tx);
      return assistantMessage;
    });
  },

  /** GET /api/chat/conversation: active conversation (owner-scoped) with its last 14 messages, or null. */
  async getConversationView(lookup: ConversationLookup, executor: DbExecutor = db): Promise<ConversationView | null> {
    const conversation = await conversationRepository.findForLookup(lookup, executor);
    if (!conversation) return null;
    const messages = await messageRepository.getRecentMessages(
      conversation.id,
      { limit: CHAT_CONFIG.MAX_HISTORY },
      executor
    );
    return { conversation, messages };
  },

  /** POST /api/chat/new: deactivates the user's active conversations (signed-in only) and creates a new one. */
  async startNewConversation(userId: string | null): Promise<ConversationRecord> {
    return db.transaction(async (tx) => {
      if (userId) await conversationRepository.deactivateAllForUser(userId, tx);
      return conversationRepository.create({ userId, isActive: true }, tx);
    });
  },
};
