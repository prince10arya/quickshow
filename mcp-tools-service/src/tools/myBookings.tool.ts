import { z } from 'zod';
import { bookingsRepository, type UserBooking } from '../repositories/bookings.repository.js';
import { formatShowDate, formatShowTime, getRelativeDateLabel } from '../utils/date.js';
import { isUuid } from '../utils/uuid.js';
import { genreNames } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

const DEFAULT_LIMIT = 6;

const formatBooking = (booking: UserBooking, now: number) => {
  const date = formatShowDate(booking.startsAt);
  return {
    bookingId: booking.bookingId,
    status: booking.status,
    movie: {
      id: booking.movie._id,
      title: booking.movie.title,
      poster: booking.movie.poster_path || null,
      genres: genreNames(booking.movie, 2),
      runtime: booking.movie.runtime ? `${booking.movie.runtime}m` : null,
    },
    showId: booking.showId,
    startsAt: booking.startsAt,
    date,
    dateLabel: getRelativeDateLabel(date),
    time: formatShowTime(booking.startsAt),
    isUpcoming: new Date(booking.startsAt).getTime() >= now,
    seats: booking.seats,
    ticketCount: booking.seats.length,
    amount: booking.amount,
    payBy: booking.payBy,
  };
};

export const myBookingsTool = defineTool({
  name: 'get_my_bookings',
  title: 'Get My Bookings',
  description:
    "Show the signed-in user's own movie bookings: movie, show date and time, seats and amount paid. Use when they ask what they booked, when their show is, or about past tickets. Never needs the user id: the system supplies it.",
  inputSchema: {
    scope: z
      .enum(['upcoming', 'past', 'all'])
      .default('upcoming')
      .describe('"upcoming" (default) for shows still to come, "past" for shows already watched, "all" for both'),
    limit: z.number().int().min(1).max(20).default(DEFAULT_LIMIT).describe('Most bookings to return'),
    userId: z.string().optional().describe('Supplied by the system from the signed-in session. Never set it.'),
  },
  handler: async ({ scope, limit, userId }) => {
    if (!isUuid(userId)) {
      return toolResult({
        success: false,
        needsLogin: true,
        message: 'The user is not signed in, so their bookings cannot be shown. Ask them to log in first.',
        bookings: [],
      });
    }

    try {
      const rows = await bookingsRepository.findByUser(userId, { scope, limit });
      const now = Date.now();
      const bookings = rows.map((row) => formatBooking(row, now));
      const next = bookings.find((booking) => booking.isUpcoming);

      const message = bookings.length
        ? next
          ? `Next show: ${next.movie.title} on ${next.dateLabel} at ${next.time}, seats ${next.seats.join(', ')}.`
          : `Found ${bookings.length} past ${bookings.length === 1 ? 'booking' : 'bookings'}.`
        : scope === 'past'
          ? 'No past bookings found.'
          : scope === 'all'
            ? 'No bookings found.'
            : 'No upcoming bookings found.';

      return toolResult({ success: true, scope, count: bookings.length, bookings, message });
    } catch (error) {
      return toolResult({ success: false, message: `Error loading bookings: ${errorMessage(error)}`, bookings: [] });
    }
  },
});
