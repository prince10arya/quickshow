import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idempotencyMiddleware } from '../idempotency/idempotency.middleware.js';
import { confirmDummyPayment, createBooking, getOccupiedSeats } from './bookings.controller.js';
import { confirmDummySchemas, createBookingSchemas, getSeatsSchemas } from './bookings.schema.js';

export const bookingsRouter = Router();

bookingsRouter.post('/create', protect, idempotencyMiddleware, validate(createBookingSchemas), createBooking);
bookingsRouter.get('/confirm-dummy/:bookingId', validate(confirmDummySchemas), confirmDummyPayment);
bookingsRouter.get('/seats/:showId', validate(getSeatsSchemas), getOccupiedSeats);
