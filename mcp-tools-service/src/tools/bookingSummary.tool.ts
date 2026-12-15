import { z } from 'zod';
import { CHAT_CONFIG } from '../config/chat.config.js';
import { seatsRepository } from '../repositories/seats.repository.js';
import { showsRepository } from '../repositories/shows.repository.js';
import { formatShowDate, formatShowTime } from '../utils/date.js';
import { SEAT_ID_PATTERN, findContiguousSeats } from '../utils/seat.js';
import { isUuid } from '../utils/uuid.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export interface BookingSummary {
  venue: string;
  movie: { id: string; title: string; poster: string };
  show: { id: string; startsAt: string; date: string; time: string };
  ticketCount: number;
  seats: string[];
  pricePerTicket: number;
  amount: number;
}

export interface BuildSummaryInput {
  showId: string;
  ticketCount: number;
  seats?: readonly string[];
}

/** Builds the verified checkout summary, or `null` when the show or the seats cannot be booked. */
export const buildVerifiedSummary = async ({
  showId,
  ticketCount,
  seats,
}: BuildSummaryInput): Promise<BookingSummary | null> => {
  if (!showId || !ticketCount || !isUuid(showId)) return null;

  const show = await showsRepository.findUpcomingById(showId);
  if (!show) return null;

  const occupiedSeats = await seatsRepository.findOccupiedSeatIds(show._id);
  const occupied = new Set(occupiedSeats);

  const suggestedSeats = findContiguousSeats(occupiedSeats, ticketCount);
  const selectedSeatsAreValid =
    Array.isArray(seats) &&
    seats.length === ticketCount &&
    new Set(seats).size === seats.length &&
    seats.every((seat) => !occupied.has(seat));

  const safeSeats = selectedSeatsAreValid ? [...seats].sort() : suggestedSeats;
  if (safeSeats.length !== ticketCount) return null;

  return {
    venue: 'QuickShow',
    movie: {
      id: show.movie._id,
      title: show.movie.title,
      poster: show.movie.poster_path,
    },
    show: {
      id: show._id,
      startsAt: show.showDateTime,
      date: formatShowDate(show.showDateTime),
      time: formatShowTime(show.showDateTime),
    },
    ticketCount,
    seats: safeSeats,
    pricePerTicket: show.showPrice,
    amount: show.showPrice * ticketCount,
  };
};

export const bookingSummaryTool = defineTool({
  name: 'prepare_booking_summary',
  title: 'Prepare Booking Summary',
  description:
    'Prepare the verified booking summary card for checkout once the user has chosen a show, ticket count, and seats. Call this when ready to show the user their booking ticket with checkout button.',
  inputSchema: {
    showId: z.string().describe('The showId being booked'),
    ticketCount: z.number().int().min(1).max(CHAT_CONFIG.MAX_TICKETS).describe('Number of tickets'),
    seats: z
      .array(z.string())
      .max(CHAT_CONFIG.MAX_TICKETS)
      .optional()
      .describe('Optional seat IDs e.g. ["A1", "A2"] if specific seats chosen'),
  },
  handler: async ({ showId, ticketCount, seats }) => {
    const sanitizedSeats = Array.isArray(seats) ? seats.filter((seat) => SEAT_ID_PATTERN.test(seat)) : undefined;

    try {
      const summary = await buildVerifiedSummary({ showId, ticketCount, seats: sanitizedSeats });
      if (!summary) {
        return toolResult({
          success: false,
          message: 'Could not create booking summary. The show may be sold out or the seats are invalid.',
        });
      }

      return toolResult({
        success: true,
        message: 'Booking summary prepared successfully.',
        bookingSummary: summary,
      });
    } catch (error) {
      return toolResult({ success: false, message: `Error building summary: ${errorMessage(error)}` });
    }
  },
});
