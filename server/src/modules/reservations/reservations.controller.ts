import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { holdReservationSchemas, reservationParamsSchemas } from './reservations.schema.js';
import { reservationService } from './reservations.service.js';

const requireUserId = (req: Request): string => {
  const userId = req.user?.sub;
  if (!userId) throw ApiError.unauthorized('Authentication required');
  return userId;
};

const readIdempotencyKey = (req: Request): string | null => {
  const header = req.headers['idempotency-key'];
  const key = (Array.isArray(header) ? header[0] : header)?.trim();
  return key ? key : null;
};

/** POST /api/reservations/hold */
export const holdSeats = asyncHandler(async (req: Request, res: Response) => {
  const { body } = getValidated<typeof holdReservationSchemas>(req);
  const reservation = await reservationService.holdSeats({
    userId: requireUserId(req),
    showId: body.showId,
    seatIds: body.seatIds,
    ttlMs: body.ttlMs,
    idempotencyKey: readIdempotencyKey(req),
  });

  res.status(201).json({
    success: true,
    reservationId: reservation._id,
    status: reservation.status,
    expiresAt: reservation.expiresAt,
    amount: reservation.amount,
    seatIds: reservation.seatIds,
  });
});

/** GET /api/reservations/:id */
export const getReservation = asyncHandler(async (req: Request, res: Response) => {
  const { params } = getValidated<typeof reservationParamsSchemas>(req);
  const reservation = await reservationService.getReservation(params.id, requireUserId(req));
  res.json({ success: true, reservation });
});

/** POST /api/reservations/:id/cancel */
export const cancelReservation = asyncHandler(async (req: Request, res: Response) => {
  const { params } = getValidated<typeof reservationParamsSchemas>(req);
  const reservation = await reservationService.cancelReservation(params.id, requireUserId(req));
  res.json({ success: true, message: 'Reservation cancelled and seats released.', reservation });
});
