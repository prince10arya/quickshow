import { z } from 'zod';
import type { RouteSchemas } from '../../middlewares/validate.middleware.js';
import { MAX_SEATS_PER_BOOKING, SEAT_ID_PATTERN } from '../inventory/inventory.types.js';

const uuid = (label: string) => z.string().trim().pipe(z.uuid({ error: `${label} must be a valid UUID.` }));

export const MAX_HOLD_TTL_MS = 15 * 60 * 1000;

export const holdReservationSchemas = {
  body: z.object({
    showId: uuid('Show ID'),
    seatIds: z
      .array(z.string().regex(SEAT_ID_PATTERN, 'Each seat must be in the format row (A-J) and number (1-9), e.g. A4.'))
      .min(1, 'At least one seat must be selected.')
      .max(MAX_SEATS_PER_BOOKING, `Cannot reserve more than ${MAX_SEATS_PER_BOOKING} seats per transaction.`)
      .refine((seats) => new Set(seats).size === seats.length, 'Seats must not repeat.'),
    ttlMs: z.number().int().min(1_000).max(MAX_HOLD_TTL_MS).optional(),
  }),
} satisfies RouteSchemas;

export const reservationParamsSchemas = {
  params: z.object({ id: uuid('Reservation ID') }),
} satisfies RouteSchemas;
