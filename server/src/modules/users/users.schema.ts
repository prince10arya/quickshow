import { z } from 'zod';

export const updateFavouriteSchemas = {
  body: z.object({
    movieId: z
      .string({ error: 'Movie ID is required in request body.' })
      .trim()
      .min(1, 'Movie ID is required in request body.'),
  }),
};

export type UpdateFavouriteBody = z.output<typeof updateFavouriteSchemas.body>;
