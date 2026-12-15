import { z } from 'zod';

const email = z
  .string({ error: 'Email is required.' })
  .trim()
  .min(1, 'Email is required.')
  .pipe(z.email('Please provide a valid email address.'))
  .transform((value) => value.toLowerCase());

export const registerSchemas = {
  body: z.object({
    name: z
      .string({ error: 'Name is required.' })
      .trim()
      .min(2, 'Name must be between 2 and 60 characters.')
      .max(60, 'Name must be between 2 and 60 characters.'),
    email,
    password: z
      .string({ error: 'Password is required.' })
      .min(6, 'Password must be at least 6 characters long.'),
    image: z.string().optional(),
  }),
};

export const loginSchemas = {
  body: z.object({
    email,
    password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.'),
  }),
};

export type RegisterBody = z.output<typeof registerSchemas.body>;
export type LoginBody = z.output<typeof loginSchemas.body>;
