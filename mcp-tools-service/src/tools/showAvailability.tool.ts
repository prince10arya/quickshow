import { z } from 'zod';
import { seatsRepository } from '../repositories/seats.repository.js';
import { showsRepository } from '../repositories/shows.repository.js';
import { formatShowDate, formatShowTime } from '../utils/date.js';
import { getSeatAvailabilityStats } from '../utils/seat.js';
import { isUuid } from '../utils/uuid.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export const showAvailabilityTool = defineTool({
  name: 'check_show_availability',
  title: 'Check Show Availability',
  description: 'Check real-time seat availability, pricing, and timing for a specific show by its showId.',
  inputSchema: {
    showId: z.string().describe('The ID of the show to inspect'),
  },
  handler: async ({ showId }) => {
    try {
      if (!isUuid(showId)) return toolResult({ success: false, message: 'Invalid show ID provided.' });

      const show = await showsRepository.findUpcomingById(showId);
      if (!show) {
        return toolResult({
          success: false,
          message: 'That show is no longer available or has already started.',
        });
      }

      const stats = getSeatAvailabilityStats(await seatsRepository.findOccupiedSeatIds(show._id));

      return toolResult({
        success: true,
        show: {
          showId: show._id,
          movieTitle: show.movie.title,
          startsAt: show.showDateTime,
          date: formatShowDate(show.showDateTime),
          time: formatShowTime(show.showDateTime),
          price: show.showPrice,
          ...stats,
        },
      });
    } catch (error) {
      return toolResult({ success: false, message: `Error checking availability: ${errorMessage(error)}` });
    }
  },
});
