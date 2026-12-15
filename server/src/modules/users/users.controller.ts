import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { usersService } from './users.service.js';
import type { updateFavouriteSchemas } from './users.schema.js';

const requireUserId = (req: Request): string => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');
  return req.user.sub;
};

export const usersController = {
  async getBookings(req: Request, res: Response) {
    const bookings = await usersService.getBookings(requireUserId(req));
    res.status(200).json({ success: true, bookings });
  },

  async getHistory(req: Request, res: Response) {
    const history = await usersService.getHistory(requireUserId(req));
    res.status(200).json({ success: true, history });
  },

  async updateFavourite(req: Request, res: Response) {
    const { body } = getValidated<typeof updateFavouriteSchemas>(req);
    await usersService.toggleFavourite(requireUserId(req), body.movieId);
    res.status(200).json({ success: true, message: 'Favourite updated successfully' });
  },

  async getFavourites(req: Request, res: Response) {
    const movies = await usersService.getFavourites(requireUserId(req));
    res.status(200).json({ success: true, movies });
  },
};
