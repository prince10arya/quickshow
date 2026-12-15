import type {
  agentEventStatusEnum,
  agentEventTypeEnum,
  messageRoleEnum,
} from '../../db/schema/enums.schema.js';

/** Free-form JSON object stored in a jsonb column (widget payloads, booking drafts, event metadata). */
export type JsonObject = Record<string, unknown>;

/** A generative-UI widget attached to an assistant message (`movie_grid`, `showtimes`, `booking_summary`, `seat_picker`). */
export type ChatWidget = JsonObject;

/** The booking summary payload (widget key `bookingSummary`). Also stored as `conversations.draft`. */
export type BookingSummaryPayload = JsonObject;

// --- conversations ---------------------------------------------------------

export interface ConversationRecord {
  id: string;
  /** null = guest conversation. */
  userId: string | null;
  draft: BookingSummaryPayload | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateConversationInput {
  userId?: string | null;
  isActive?: boolean;
}

/** Selects which conversation a caller means: an explicit id (owner-scoped) or "my latest active one". */
export interface ConversationLookup {
  userId: string | null;
  conversationId?: string | null | undefined;
}

// --- messages --------------------------------------------------------------

export type MessageRole = (typeof messageRoleEnum.enumValues)[number];

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: MessageRole;
  /** '' when the message had no text (the column is nullable). */
  content: string;
  widgets: ChatWidget[];
  bookingSummary: BookingSummaryPayload | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMessageInput {
  conversationId: string;
  role: MessageRole;
  content?: string | null;
  widgets?: readonly ChatWidget[] | null;
  bookingSummary?: BookingSummaryPayload | null;
}

export interface RecentMessagesOptions {
  /** Clamped to 1..100, default 20. */
  limit?: number;
  /** Rough cut-off (4 chars per token) that drops the OLDEST messages first. */
  maxTokens?: number;
}

/** What the agent receives as conversation history. */
export interface ChatHistoryItem {
  role: MessageRole;
  content: string;
}

/** A conversation with its latest messages (chronological). */
export interface ConversationView {
  conversation: ConversationRecord;
  messages: ChatMessage[];
}

// --- summaries -------------------------------------------------------------

export interface ConversationSummaryRecord {
  id: string;
  conversationId: string;
  summary: string;
  summarizedUntilMessageId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

// --- agent events ----------------------------------------------------------

export type AgentEventType = (typeof agentEventTypeEnum.enumValues)[number];
export type AgentEventStatus = (typeof agentEventStatusEnum.enumValues)[number];

export const AGENT_EVENT_TYPE = {
  TOOL_START: 'tool:start',
  TOOL_SUCCESS: 'tool:success',
  TOOL_ERROR: 'tool:error',
  AGENT_STATUS: 'agent:status',
} as const satisfies Record<string, AgentEventType>;

export const AGENT_EVENT_STATUS = {
  PENDING: 'pending',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
} as const satisfies Record<string, AgentEventStatus>;

export interface AgentEventRecord {
  id: string;
  conversationId: string;
  messageId: string | null;
  type: AgentEventType;
  toolName: string | null;
  status: AgentEventStatus;
  message: string | null;
  metadata: JsonObject;
  startedAt: Date | null;
  completedAt: Date | null;
  durationMs: number | null;
  createdAt: Date;
}

export interface CreateAgentEventInput {
  conversationId: string;
  messageId?: string | null;
  type: AgentEventType;
  toolName?: string | null;
  status?: AgentEventStatus;
  message?: string | null;
  metadata?: JsonObject;
  /** Defaults to now. */
  startedAt?: Date | null;
  completedAt?: Date | null;
  durationMs?: number | null;
}

/** Fields `updateEvent` can change. `undefined` = leave as is. */
export interface AgentEventUpdate {
  messageId?: string | null;
  status?: AgentEventStatus;
  message?: string | null;
  metadata?: JsonObject;
  completedAt?: Date | null;
  durationMs?: number | null;
}

// --- legacy (Mongo-era) API shapes ----------------------------------------

/** Element of `conversation.messages` in GET /api/chat/conversation. */
export interface LegacyChatMessage {
  _id: string;
  role: MessageRole;
  content: string;
  widgets: ChatWidget[];
  bookingSummary: BookingSummaryPayload | null;
  createdAt: string;
  updatedAt: string;
}

/** `conversation` in GET /api/chat/conversation. */
export interface LegacyConversation {
  _id: string;
  user: string | null;
  messages: LegacyChatMessage[];
  draft: BookingSummaryPayload | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
