import { z } from 'zod';
import { CHAT_CONFIG } from '../config/chat.config.js';
import { moviesRepository } from '../repositories/movies.repository.js';
import { seatsRepository } from '../repositories/seats.repository.js';
import { showsRepository } from '../repositories/shows.repository.js';
import { formatShowDate, formatShowTime, getRelativeDateLabel } from '../utils/date.js';
import { TIME_BANDS, rankShowsByTime } from '../utils/preference-ranking.js';
import { getSeatAvailabilityStats } from '../utils/seat.js';
import { genreNames, roundedRating } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const searchShowsTool = defineTool({
  name: 'search_upcoming_shows',
  title: 'Search Upcoming Shows',
  description:
    'Find real upcoming QuickShow movie showtimes by movie title and optional date (YYYY-MM-DD in IST). Returns show timings, ticket prices, and available seats.',
  inputSchema: {
    query: z.string().describe('The movie title or search term (e.g. "Interstellar")'),
    date: z.string().optional().describe('Optional IST date in YYYY-MM-DD format (e.g. "2026-09-23")'),
    preferredTime: z.enum(TIME_BANDS).optional().describe('Part of the day to list first. Supplied by the system.'),
  },
  handler: async ({ query, date, preferredTime }) => {
    const validDate = date && ISO_DATE.test(date) ? date : undefined;

    try {
      const movies = await moviesRepository.searchByTitle(query?.trim() ?? '', 10);
      if (!movies.length) {
        return toolResult({
          success: false,
          message: query ? `No movies found matching "${query}".` : 'No movies found.',
          shows: [],
        });
      }

      const shows = await showsRepository.findUpcomingByMovieIds({
        movieIds: movies.map((movie) => movie._id),
        date: validDate,
        timeZone: CHAT_CONFIG.TIME_ZONE,
        limit: 30,
      });
      const occupiedByShow = await seatsRepository.findOccupiedByShowIds(shows.map((show) => show._id));

      const formatted = rankShowsByTime(shows.map((show) => {
        const stats = getSeatAvailabilityStats(occupiedByShow.get(show._id) ?? []);
        const showDate = formatShowDate(show.showDateTime);
        return {
          showId: show._id,
          movieId: show.movie._id,
          title: show.movie.title || 'Unknown Title',
          poster: show.movie.poster_path || null,
          genres: genreNames(show.movie, 3),
          rating: roundedRating(show.movie.vote_average),
          runtime: show.movie.runtime ? `${show.movie.runtime}m` : null,
          startsAt: show.showDateTime,
          date: showDate,
          dateLabel: getRelativeDateLabel(showDate),
          time: formatShowTime(show.showDateTime),
          price: show.showPrice,
          availableSeats: stats.availableCount,
          isHouseFull: stats.isHouseFull,
        };
      }), preferredTime);

      return toolResult({ success: true, count: formatted.length, shows: formatted });
    } catch (error) {
      return toolResult({ success: false, message: `Error searching shows: ${errorMessage(error)}`, shows: [] });
    }
  },
});
