import { z } from 'zod';
import { moviesRepository } from '../repositories/movies.repository.js';
import { formatMovieSummary } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

export const listByGenreTool = defineTool({
  name: 'list_movies_by_genre',
  title: 'List Movies by Genre',
  description:
    'Search and return movies belonging to a specific genre (e.g. "Action", "Comedy", "Sci-Fi", "Drama", "Horror", "Animation"). Call this whenever the user asks for movies of a specific genre or style.',
  inputSchema: {
    genre: z
      .string()
      .describe('The genre name to search for (e.g. "Action", "Comedy", "Sci-Fi", "Drama", "Horror")'),
  },
  handler: async ({ genre }) => {
    try {
      const cleanGenre = genre?.trim();
      if (!cleanGenre) {
        return toolResult({ success: false, message: 'Please provide a valid genre name.', movies: [] });
      }

      const movies = await moviesRepository.listByGenre(cleanGenre, 10);
      const formatted = movies.map(formatMovieSummary);

      return toolResult({
        success: true,
        genre: cleanGenre,
        count: formatted.length,
        movies: formatted,
        message: formatted.length
          ? `Found ${formatted.length} ${cleanGenre} movies available at QuickShow.`
          : `No ${cleanGenre} movies found in our catalog. Try another genre like Action or Sci-Fi!`,
      });
    } catch (error) {
      return toolResult({
        success: false,
        message: `Failed to search by genre: ${errorMessage(error)}`,
        movies: [],
      });
    }
  },
});
