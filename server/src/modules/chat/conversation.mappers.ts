import type {
  ChatMessage,
  ConversationRecord,
  ConversationView,
  LegacyChatMessage,
  LegacyConversation,
} from './conversation.types.js';

/** ChatMessage -> the element shape the React client reads (`_id`, ISO timestamps). */
export const toLegacyMessage = (message: ChatMessage): LegacyChatMessage => ({
  _id: message.id,
  role: message.role,
  content: message.content,
  widgets: message.widgets,
  bookingSummary: message.bookingSummary,
  createdAt: message.createdAt.toISOString(),
  updatedAt: message.updatedAt.toISOString(),
});

/** Conversation + its messages -> the `conversation` object of GET /api/chat/conversation. */
export const toLegacyConversation = (
  conversation: ConversationRecord,
  messages: readonly ChatMessage[]
): LegacyConversation => ({
  _id: conversation.id,
  user: conversation.userId,
  messages: messages.map(toLegacyMessage),
  draft: conversation.draft,
  isActive: conversation.isActive,
  createdAt: conversation.createdAt.toISOString(),
  updatedAt: conversation.updatedAt.toISOString(),
});

export const viewToLegacyConversation = (view: ConversationView): LegacyConversation =>
  toLegacyConversation(view.conversation, view.messages);
