import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idempotencyMiddleware } from '../idempotency/idempotency.middleware.js';
import { cancelReservation, getReservation, holdSeats } from './reservations.controller.js';
import { holdReservationSchemas, reservationParamsSchemas } from './reservations.schema.js';

export const reservationsRouter = Router();

reservationsRouter.post('/hold', protect, idempotencyMiddleware, validate(holdReservationSchemas), holdSeats);
reservationsRouter.get('/:id', protect, validate(reservationParamsSchemas), getReservation);
reservationsRouter.post('/:id/cancel', protect, validate(reservationParamsSchemas), cancelReservation);
