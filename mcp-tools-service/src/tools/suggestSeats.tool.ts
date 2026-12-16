import { z } from 'zod';
import { CHAT_CONFIG } from '../config/chat.config.js';
import { seatsRepository } from '../repositories/seats.repository.js';
import { showsRepository } from '../repositories/shows.repository.js';
import { formatShowDate, formatShowTime } from '../utils/date.js';
import { SEAT_POSITIONS, rankContiguousGroups } from '../utils/preference-ranking.js';
import { isUuid } from '../utils/uuid.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export const suggestSeatsTool = defineTool({
  name: 'suggest_contiguous_seats',
  title: 'Suggest Contiguous Seats',
  description:
    'Find and suggest available contiguous seats together for a real showId and number of tickets (1 to 5).',
  inputSchema: {
    showId: z.string().describe('The showId returned from search_upcoming_shows'),
    ticketCount: z
      .number()
      .int()
      .min(1)
      .max(CHAT_CONFIG.MAX_TICKETS)
      .describe('Number of tickets needed (1 to 5)'),
    preferredPosition: z.enum(SEAT_POSITIONS).optional().describe('Soft preference for a row band. Supplied by the system, not the user.'),
    avoidPositions: z.array(z.enum(SEAT_POSITIONS)).max(2).optional().describe('Row bands to use only as a last resort. Supplied by the system.'),
  },
  handler: async ({ showId, ticketCount, preferredPosition, avoidPositions }) => {
    try {
      if (!isUuid(showId)) return toolResult({ success: false, seats: [], message: 'That show is not available.' });

      const show = await showsRepository.findUpcomingById(showId);
      if (!show) return toolResult({ success: false, seats: [], message: 'That show is no longer available.' });

      const occupiedSeats = await seatsRepository.findOccupiedSeatIds(show._id);
      const ranked = rankContiguousGroups(occupiedSeats, ticketCount, { preferredPosition, avoidPositions });
      const seats = ranked.groups[0] ?? [];
      const personalised = Boolean(preferredPosition) || (avoidPositions?.length ?? 0) > 0;

      const details = {
        seats,
        ticketCount,
        showId,
        movieTitle: show.movie.title || 'Selected Show',
        pricePerTicket: show.showPrice,
        totalAmount: show.showPrice * ticketCount,
        occupiedSeats,
        date: formatShowDate(show.showDateTime),
        time: formatShowTime(show.showDateTime),
        // Next best groups, so the UI and the recommendation log know what else was on offer. Present only when ranked.
        ...(personalised ? { alternatives: ranked.groups.slice(1, 3), unmetPreferences: ranked.unmet } : {}),
      };

      if (!seats.length) {
        return toolResult({
          success: false,
          ...details,
          message: `No contiguous ${ticketCount} seats remain for that show. You can select your preferred seats on the screen layout below.`,
        });
      }

      return toolResult({
        success: true,
        ...details,
        message:
          personalised && ranked.unmet.length > 0
            ? `Contiguous seats ${seats.join(', ')} found, but ${ranked.unmet.join('; ')}.`
            : `Great! Contiguous seats ${seats.join(', ')} found.`,
      });
    } catch (error) {
      return toolResult({ success: false, seats: [], message: `Error suggesting seats: ${errorMessage(error)}` });
    }
  },
});
