import type { BookingSession } from '../booking-sessions/booking-session.types.js';
import type { ChatMessage } from '../chat/conversation.types.js';
import type { Memory, UserPreference } from '../memory/memory.types.js';

export { INTENT_TYPES, type IntentType } from '../memory/memory.types.js';

/** A past paid booking, summarised for the prompt. */
export interface PastBooking {
  bookingId: string;
  movieTitle: string;
  showTime: string;
  seats: string[];
  amount: number;
  createdAt: string;
}

/** Everything the agent is told about the conversation, the user and the current booking session. */
export interface AgentContext {
  recentMessages: ChatMessage[];
  conversationSummary: string | null;
  bookingState: BookingSession | null;
  userPreferences: UserPreference[];
  relevantMemories: Memory[];
  recentBookings: PastBooking[];
  contextBuilderMs?: number;
}
