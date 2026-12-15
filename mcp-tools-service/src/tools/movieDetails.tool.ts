import { z } from 'zod';
import { moviesRepository, type Movie } from '../repositories/movies.repository.js';
import { genreNames, roundedRating } from './movie-format.js';
import { defineTool, errorMessage, toolResult } from './tool-types.js';

const castName = (cast: unknown): string | undefined => {
  if (typeof cast === 'string') return cast;
  if (typeof cast === 'object' && cast !== null) {
    const { name, original_name: originalName } = cast as Record<string, unknown>;
    if (typeof name === 'string' && name) return name;
    if (typeof originalName === 'string') return originalName;
  }
  return undefined;
};

const topCast = (casts: unknown): (string | undefined)[] =>
  Array.isArray(casts) ? casts.slice(0, 5).map(castName) : [];

export const movieDetailsTool = defineTool({
  name: 'get_movie_details',
  title: 'Get Movie Details',
  description:
    'Retrieve in-depth details about a specific movie including synopsis, cast, runtime, release date, rating, and genres. Call this when the user asks what a movie is about, who is in it, or for details on a specific title.',
  inputSchema: {
    movieId: z.string().optional().describe('The ID of the movie if known'),
    title: z.string().optional().describe('The title of the movie to search for'),
  },
  handler: async ({ movieId, title }) => {
    try {
      let movie: Movie | null = null;
      if (movieId) movie = await moviesRepository.findById(movieId);
      if (!movie && title?.trim()) movie = await moviesRepository.findFirstByTitle(title.trim());

      if (!movie) {
        return toolResult({
          success: false,
          message: `Movie "${title || movieId}" not found in QuickShow catalog.`,
        });
      }

      return toolResult({
        success: true,
        movie: {
          id: movie._id,
          title: movie.title,
          overview: movie.overview,
          tagline: movie.tagline,
          poster: movie.poster_path,
          backdrop: movie.backdrop_path[0] ?? null,
          genres: genreNames(movie),
          rating: roundedRating(movie.vote_average),
          runtime: movie.runtime ? `${movie.runtime} minutes` : 'N/A',
          releaseDate: movie.release_date,
          casts: topCast(movie.casts),
        },
      });
    } catch (error) {
      return toolResult({ success: false, message: `Error fetching movie details: ${errorMessage(error)}` });
    }
  },
});
