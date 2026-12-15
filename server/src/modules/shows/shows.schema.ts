import { z } from 'zod';

export const getShowSchemas = {
  params: z.object({
    movieId: z.string({ error: 'Movie ID is required in URL path.' }).trim().min(1, 'Movie ID is required in URL path.'),
  }),
};

const showDate = z
  .string({ error: 'Show date is required.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Show date must be in YYYY-MM-DD format.');

const showTime = z
  .string({ error: 'Show times must be an array of time strings.' })
  .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Show time must be in HH:mm format.');

export const addShowSchemas = {
  body: z.object({
    movieId: z.string({ error: 'Movie ID is required.' }).trim().min(1, 'Movie ID is required.'),
    showPrice: z.coerce
      .number({ error: 'Show price must be a positive number.' })
      .min(1, 'Show price must be a positive number.'),
    showsInput: z
      .array(
        z.object({
          date: showDate,
          time: z.array(showTime, { error: 'Show times must be an array of time strings.' }).min(1, 'Show times must be an array of time strings.'),
        }),
        { error: 'showsInput must be an array with at least one show date/time definition.' }
      )
      .min(1, 'showsInput must be an array with at least one show date/time definition.'),
  }),
};
