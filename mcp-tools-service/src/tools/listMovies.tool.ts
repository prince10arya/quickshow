import { moviesRepository } from '../repositories/movies.repository.js';
import { formatMovieSummary } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export const listMoviesTool = defineTool({
  name: 'list_all_movies',
  title: 'List All Movies',
  description:
    'List all movies currently available or playing at QuickShow. Call this whenever the user asks what movies are playing, asks for movie recommendations, or wants to see the movie catalog.',
  inputSchema: {},
  handler: async () => {
    try {
      let movies = await moviesRepository.listWithUpcomingShows(12);
      if (!movies.length) movies = await moviesRepository.listTopRated(10);

      const formatted = movies.map(formatMovieSummary);
      return toolResult({ success: true, count: formatted.length, movies: formatted });
    } catch (error) {
      return toolResult({ success: false, message: `Failed to list movies: ${errorMessage(error)}`, movies: [] });
    }
  },
});
