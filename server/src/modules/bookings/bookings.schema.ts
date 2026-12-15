import { z } from 'zod';
import type { RouteSchemas } from '../../middlewares/validate.middleware.js';
import { MAX_SEATS_PER_BOOKING, SEAT_ID_PATTERN } from '../inventory/inventory.types.js';

const uuid = (label: string) => z.string().trim().pipe(z.uuid({ error: `${label} must be a valid UUID.` }));

export const createBookingSchemas = {
  body: z.object({
    showId: uuid('Show ID'),
    selectedSeats: z
      .array(z.string().regex(SEAT_ID_PATTERN, 'Each seat must be in the format row (A-J) and number (1-9), e.g. A4.'), {
        error: `You must select between 1 and ${MAX_SEATS_PER_BOOKING} seats.`,
      })
      .min(1, `You must select between 1 and ${MAX_SEATS_PER_BOOKING} seats.`)
      .max(MAX_SEATS_PER_BOOKING, `You must select between 1 and ${MAX_SEATS_PER_BOOKING} seats.`)
      .refine((seats) => new Set(seats).size === seats.length, 'Seats must not repeat.'),
    reservationId: uuid('Reservation ID').optional(),
  }),
} satisfies RouteSchemas;

export const confirmDummySchemas = {
  params: z.object({ bookingId: uuid('Booking ID') }),
} satisfies RouteSchemas;

export const getSeatsSchemas = {
  params: z.object({ showId: uuid('Show ID') }),
} satisfies RouteSchemas;
