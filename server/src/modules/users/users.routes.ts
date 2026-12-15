import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { usersController } from './users.controller.js';
import { updateFavouriteSchemas } from './users.schema.js';

export const usersRouter = Router();

usersRouter.get('/bookings', protect, asyncHandler(usersController.getBookings));
usersRouter.get('/history', protect, asyncHandler(usersController.getHistory));
usersRouter.post(
  '/update-favourite',
  protect,
  validate(updateFavouriteSchemas),
  asyncHandler(usersController.updateFavourite)
);
usersRouter.get('/favourites', protect, asyncHandler(usersController.getFavourites));
