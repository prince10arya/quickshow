import type { BookingSession } from '../booking-sessions/booking-session.types.js';
import type { AgentContext } from '../context/context.types.js';
import type { UsageMessage } from './budget/budget.service.js';
import type { BookingSummaryPayload, ChatHistoryItem } from './conversation.types.js';

// --- generative UI widgets (payload keys `movies`, `shows`, `bookingSummary` are part of the client contract) ---

export type MovieGridWidget = { type: 'movie_grid'; genre: string | null; movies: unknown[] };
export type ShowtimesWidget = { type: 'showtimes'; shows: unknown[] };
export type MyBookingsWidget = { type: 'my_bookings'; bookings: unknown[] };
export type BookingSummaryWidget = { type: 'booking_summary'; bookingSummary: BookingSummaryPayload };
export type SeatPickerWidget = {
  type: 'seat_picker';
  showId: string;
  movieTitle: string;
  selectedSeats: unknown[];
  ticketCount: number;
  pricePerTicket: number;
  totalAmount: number;
  occupiedSeats: unknown[];
  date: string | null;
  time: string | null;
  /** Set when the seats were recommended to a signed-in user; lets the client report what they chose. */
  recommendationId?: string;
};

export type GenerativeWidget = MovieGridWidget | ShowtimesWidget | MyBookingsWidget | BookingSummaryWidget | SeatPickerWidget;

// --- SSE events the client reads (see client/src/components/chat/hooks/useChatStream.js) ---

export type TokenEvent = { type: 'token'; token: string };
export type ToolStartEvent = {
  type: 'tool_start';
  tool: string;
  toolName: string;
  input: unknown;
  timestamp: number;
};
export type ToolEndEvent = {
  type: 'tool_end';
  tool: string;
  toolName: string;
  output: unknown;
  durationMs: number;
  widget: GenerativeWidget | null;
};
export type UiEvent = { type: 'ui'; widget: GenerativeWidget };

/** Events emitted while the agent is running. */
export type AgentEmittedEvent = TokenEvent | ToolStartEvent | ToolEndEvent | UiEvent;

/** `bookingState` as the client has always received it: the session plus the Mongo-era `_id` alias. */
export type LegacyBookingState = BookingSession & { _id: string };

export type DoneEvent = {
  type: 'done';
  conversationId: string;
  message: string;
  bookingSummary: BookingSummaryPayload | null;
  generativeWidgets: GenerativeWidget[];
  bookingState: LegacyBookingState | null;
};
export type StreamErrorEvent = { type: 'error'; code: string; message: string };

export type ChatStreamEvent = AgentEmittedEvent | DoneEvent | StreamErrorEvent;

// --- agent runner contract (the service depends on this, tests inject a fake) ---

export interface AgentRunInput {
  message: string;
  /** Conversation history BEFORE this message. */
  history: readonly ChatHistoryItem[];
  onEvent: (event: AgentEmittedEvent) => void;
  userId: string | null;
  conversationId: string;
  context: AgentContext | null;
  /** Called (also on failure) with the LLM messages that carry token usage, so the caller can settle the budget. */
  onUsage?: (messages: UsageMessage[]) => void;
}

export interface AgentRunResult {
  message: string;
  bookingSummary: BookingSummaryPayload | null;
  generativeWidgets: GenerativeWidget[];
  bookingState: BookingSession | null;
}

export type AgentRunner = (input: AgentRunInput) => Promise<AgentRunResult>;

// --- service level inputs / outputs ---

export interface ChatTurnInput {
  userId: string | null;
  /** Already validated and trimmed. */
  message: string;
  conversationId?: string | null | undefined;
  /** Client supplied history, only used when the stored conversation has none. */
  guestHistory?: unknown;
}

export interface ChatTurnResult {
  conversationId: string;
  message: string;
  bookingSummary: BookingSummaryPayload | null;
  generativeWidgets: GenerativeWidget[];
  bookingState: LegacyBookingState | null;
}

/** JSON body of POST /api/chat/messages (without `success`). */
export interface ChatMessageResponse extends ChatTurnResult {
  status: 'ready' | 'collecting';
}
