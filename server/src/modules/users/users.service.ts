import { db, type Database } from '../../config/db.js';
import { ApiError } from '../../utils/api-error.js';
import type { MovieResponse } from '../shows/shows.types.js';
import type { BookingListItem } from './booking-projection.js';
import { userBookingsRepository } from './user-bookings.repository.js';
import { userFavoritesRepository } from './user-favorites.repository.js';
import { usersRepository } from './users.repository.js';

export interface UsersServiceDeps {
  database: Database;
  now: () => Date;
}

export const createUsersService = (deps: UsersServiceDeps) => {
  const requireUser = async (userId: string): Promise<void> => {
    const user = await usersRepository.findById(userId);
    if (!user) throw ApiError.notFound('User not found');
  };

  return {
    getBookings(userId: string): Promise<BookingListItem[]> {
      return userBookingsRepository.listByUser(userId);
    },

    /** Paid bookings whose show has already started. */
    getHistory(userId: string): Promise<BookingListItem[]> {
      return userBookingsRepository.listHistoryByUser(userId, deps.now());
    },

    /** Adds the movie to the user's favourites, or removes it when it is already there. */
    async toggleFavourite(userId: string, movieId: string): Promise<{ favourited: boolean }> {
      await requireUser(userId);
      if (!(await userFavoritesRepository.movieExists(movieId))) throw ApiError.notFound('Movie not found');

      return deps.database.transaction(async (tx) => {
        const removed = await userFavoritesRepository.remove(userId, movieId, tx);
        if (removed) return { favourited: false };
        await userFavoritesRepository.add(userId, movieId, tx);
        return { favourited: true };
      });
    },

    async getFavourites(userId: string): Promise<MovieResponse[]> {
      await requireUser(userId);
      return userFavoritesRepository.listMovies(userId);
    },
  };
};

export const usersService = createUsersService({ database: db, now: () => new Date() });
