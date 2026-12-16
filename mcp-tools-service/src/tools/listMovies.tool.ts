import { z } from 'zod';
import { moviesRepository } from '../repositories/movies.repository.js';
import { rankMoviesByGenre } from '../utils/preference-ranking.js';
import { formatMovieSummary } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export const listMoviesTool = defineTool({
  name: 'list_all_movies',
  title: 'List All Movies',
  description:
    'List all movies currently available or playing at QuickShow. Call this whenever the user asks what movies are playing, asks for movie recommendations, or wants to see the movie catalog.',
  inputSchema: {
    preferredGenres: z.array(z.string().max(40)).max(10).optional().describe('Genres to list first. Supplied by the system.'),
    avoidGenres: z.array(z.string().max(40)).max(10).optional().describe('Genres to list last. Supplied by the system.'),
  },
  handler: async ({ preferredGenres, avoidGenres }) => {
    try {
      let movies = await moviesRepository.listWithUpcomingShows(12);
      if (!movies.length) movies = await moviesRepository.listTopRated(10);

      const formatted = rankMoviesByGenre(movies.map(formatMovieSummary), preferredGenres, avoidGenres);
      return toolResult({ success: true, count: formatted.length, movies: formatted });
    } catch (error) {
      return toolResult({ success: false, message: `Failed to list movies: ${errorMessage(error)}`, movies: [] });
    }
  },
});
