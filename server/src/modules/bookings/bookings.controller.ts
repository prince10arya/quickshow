import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { inventoryService } from '../inventory/inventory.service.js';
import { bookingService } from './bookings.service.js';
import { confirmDummySchemas, createBookingSchemas, getSeatsSchemas } from './bookings.schema.js';

const DEFAULT_CLIENT_URL = 'http://localhost:5173';

/** POST /api/bookings/create */
export const createBooking = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.sub;
  if (!userId) throw ApiError.unauthorized('Authentication required');

  const { body } = getValidated<typeof createBookingSchemas>(req);
  const result = await bookingService.createBooking({
    userId,
    showId: body.showId,
    selectedSeats: body.selectedSeats,
    reservationId: body.reservationId,
    origin: req.headers.origin,
  });
  res.json(result);
});

/** GET /api/bookings/confirm-dummy/:bookingId: confirms a dummy payment and redirects to the client. */
export const confirmDummyPayment = asyncHandler(async (req: Request, res: Response) => {
  if (!env.DUMMY_PAYMENT) throw new ApiError(403, 'Dummy payments are disabled.', 'FORBIDDEN');

  const { params } = getValidated<typeof confirmDummySchemas>(req);
  await bookingService.confirmBooking(params.bookingId, { provider: 'dummy' });
  res.redirect(`${env.CLIENT_URL ?? DEFAULT_CLIENT_URL}/my-bookings`);
});

/** GET /api/bookings/seats/:showId: durable occupied seats plus live holds. */
export const getOccupiedSeats = asyncHandler(async (req: Request, res: Response) => {
  const { params } = getValidated<typeof getSeatsSchemas>(req);
  const occupiedSeats = await inventoryService.getOccupiedSeats(params.showId);
  res.status(200).json({ success: true, occupiedSeats });
});
