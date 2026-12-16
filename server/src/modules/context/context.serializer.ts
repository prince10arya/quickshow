import { parsePreferenceAnswer, parsePreferenceSignals } from '../memory/preference-signal.parser.js';
import { resolvePreferences, type ResolvedPreference } from '../memory/preference-resolver.js';
import type { AgentContext } from './context.types.js';

export const CONTEXT_LIMITS = {
  MAX_RECENT_MESSAGES: 20,
  MAX_SUMMARY_CHARS: 1000,
  MAX_MEMORIES: 5,
  MAX_MEMORY_CHARS: 500,
  MAX_BOOKINGS: 3,
} as const;

const TIER_LABEL = { current_instruction: 'this booking', explicit: 'explicit', implicit: 'inferred', candidate: 'unconfirmed' } as const;

const describe = ({ key, value, polarity, tier, overrides }: ResolvedPreference): string => {
  const saved = overrides.filter((o) => o.polarity === 'positive').map((o) => o.value);
  const note = tier === 'current_instruction' && saved.length > 0 ? `; saved preference ${saved.join(', ')} stays unchanged` : '';
  return `- ${polarity === 'negative' ? 'avoid ' : ''}${key}: ${value} (${TIER_LABEL[tier]}${note})`;
};

/** The preferences that apply to this request. Shared by the prompt and the tool inputs so both always agree. */
export const resolveContextPreferences = (context: AgentContext, currentRequest: string) => {
  const booking = context.bookingState;
  const parsed = parsePreferenceSignals(currentRequest);
  const saved = Array.isArray(context.userPreferences) ? context.userPreferences : [];
  // Values the resolver understands are plain text. Anything else (older array values) is shown as it was saved.
  const text = saved.filter((p): p is typeof p & { value: string } => typeof p.value === 'string');
  const legacy = saved.filter((p) => typeof p.value !== 'string');
  const resolution = resolvePreferences({
    current: parsed.signals,
    session: Array.isArray(booking?.temporaryPreferences) ? booking.temporaryPreferences : [],
    stored: text,
  });
  return { ...resolution, parsed, legacy };
};

export class ContextSerializer {
  private preferenceLines(context: AgentContext, currentRequest: string): string[] {
    const booking = context.bookingState;
    const { resolved, clarifications, parsed, legacy } = resolveContextPreferences(context, currentRequest);

    const lines = [
      ...resolved.map(describe),
      ...legacy.map((p) => {
        const value = Array.isArray(p.value) ? p.value.join(', ') : String(p.value);
        return `- ${p.polarity === 'negative' ? 'avoid ' : ''}${p.key}: ${value} (${p.source})`;
      }),
      ...clarifications.map((c) => `- Ask the user which they want for ${c.key}: ${c.values.join(' or ')}.`),
    ];

    // A bare "I like X" is not saved until the user says whether it is for good.
    const pending = booking?.slots?.pendingPreference ?? parsed.ambiguous[0];
    if (pending && parsePreferenceAnswer(currentRequest) === null) {
      lines.push(`- The user said they like ${pending.value} (${pending.key}). Ask whether to remember that for good or only for this booking. Do not assume.`);
    }
    return lines;
  }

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
      if (booking.pendingConfirmation) {
        lines.push(`Waiting for the user's explicit yes: ${booking.pendingConfirmation.action}`);
      }
      sections.push(lines.join('\n'));
    }

    // 2. User preferences, resolved: what the user says now beats this booking's overrides, which beat what is saved
    const preferenceLines = this.preferenceLines(context, currentRequest);
    if (preferenceLines.length > 0) sections.push(['## USER PREFERENCES', ...preferenceLines].join('\n'));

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
