import { z } from 'zod';
import { CHAT_CONFIG } from '../config/chat.config.js';
import { seatsRepository } from '../repositories/seats.repository.js';
import { showsRepository } from '../repositories/shows.repository.js';
import { formatShowDate, formatShowTime } from '../utils/date.js';
import { findContiguousSeats } from '../utils/seat.js';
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
  },
  handler: async ({ showId, ticketCount }) => {
    try {
      if (!isUuid(showId)) return toolResult({ success: false, seats: [], message: 'That show is not available.' });

      const show = await showsRepository.findUpcomingById(showId);
      if (!show) return toolResult({ success: false, seats: [], message: 'That show is no longer available.' });

      const occupiedSeats = await seatsRepository.findOccupiedSeatIds(show._id);
      const seats = findContiguousSeats(occupiedSeats, ticketCount);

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
        message: `Great! Contiguous seats ${seats.join(', ')} found.`,
      });
    } catch (error) {
      return toolResult({ success: false, seats: [], message: `Error suggesting seats: ${errorMessage(error)}` });
    }
  },
});
