import type { AgentContext } from './context.types.js';

export const CONTEXT_LIMITS = {
  MAX_RECENT_MESSAGES: 20,
  MAX_SUMMARY_CHARS: 1000,
  MAX_MEMORIES: 5,
  MAX_MEMORY_CHARS: 500,
  MAX_BOOKINGS: 3,
} as const;

export class ContextSerializer {
  /**
   * Serialises the AgentContext into bounded, sanitised Markdown for the LLM: strips DB metadata (ids of
   * messages/memories never appear), enforces the context limits and formats each section cleanly.
   */
  serialize(context: AgentContext | null | undefined, currentRequest = ''): string {
    if (!context) return '';

    const sections: string[] = [];

    // 1. Current booking state
    if (context.bookingState) {
      const booking = context.bookingState;
      const lines = ['## CURRENT BOOKING SESSION', `Status: ${booking.status || 'browsing'}`];
      if (booking.movieTitle) lines.push(`Movie: ${booking.movieTitle}`);
      if (booking.showId) lines.push(`Show ID: ${booking.showId}`);
      if (booking.theatreId) lines.push(`Theatre: ${booking.theatreId}`);
      if (booking.seatCount > 0) lines.push(`Seats requested: ${booking.seatCount}`);
      if (Array.isArray(booking.selectedSeats) && booking.selectedSeats.length > 0) {
        lines.push(`Selected seats: ${booking.selectedSeats.join(', ')}`);
      }
      sections.push(lines.join('\n'));
    }

    // 2. User preferences
    if (Array.isArray(context.userPreferences) && context.userPreferences.length > 0) {
      const lines = ['## USER PREFERENCES'];
      for (const pref of context.userPreferences) {
        const value = Array.isArray(pref.value) ? pref.value.join(', ') : String(pref.value);
        lines.push(`- ${pref.key}: ${value} (${pref.source})`);
      }
      sections.push(lines.join('\n'));
    }

    // 3. Conversation summary
    if (context.conversationSummary && typeof context.conversationSummary === 'string') {
      sections.push(`## CONVERSATION SUMMARY\n${context.conversationSummary.slice(0, CONTEXT_LIMITS.MAX_SUMMARY_CHARS)}`);
    }

    // 4. Relevant long-term memory
    if (Array.isArray(context.relevantMemories) && context.relevantMemories.length > 0) {
      const lines = ['## RELEVANT MEMORY'];
      for (const memory of context.relevantMemories.slice(0, CONTEXT_LIMITS.MAX_MEMORIES)) {
        lines.push(`- ${(memory.content || '').slice(0, CONTEXT_LIMITS.MAX_MEMORY_CHARS)}`);
      }
      sections.push(lines.join('\n'));
    }

    // 5. Past relevant bookings
    if (Array.isArray(context.recentBookings) && context.recentBookings.length > 0) {
      const lines = ['## PAST BOOKINGS'];
      for (const booking of context.recentBookings.slice(0, CONTEXT_LIMITS.MAX_BOOKINGS)) {
        const seats = Array.isArray(booking.seats) ? booking.seats.join(', ') : '';
        lines.push(`- ${booking.movieTitle || 'Movie'} (${booking.showTime || 'Date'}) - Seats: ${seats}`);
      }
      sections.push(lines.join('\n'));
    }

    // 6. Recent conversation
    if (Array.isArray(context.recentMessages) && context.recentMessages.length > 0) {
      const lines = ['## RECENT CONVERSATION'];
      for (const message of context.recentMessages.slice(-CONTEXT_LIMITS.MAX_RECENT_MESSAGES)) {
        const role = message.role === 'user' ? 'User' : 'Assistant';
        const content = (message.content || '').trim();
        if (content) lines.push(`${role}: ${content}`);
      }
      sections.push(lines.join('\n'));
    }

    // 7. Current request
    if (currentRequest && typeof currentRequest === 'string') {
      sections.push(`## CURRENT REQUEST\n${currentRequest.trim()}`);
    }

    return sections.join('\n\n');
  }
}

export const contextSerializer = new ContextSerializer();
