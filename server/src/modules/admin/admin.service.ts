import { usersRepository } from '../users/users.repository.js';
import { adminRepository } from './admin.repository.js';
import type { AdminBooking, AdminShow, DashboardData } from './admin.types.js';

export interface AdminServiceDeps {
  now: () => Date;
}

export const createAdminService = (deps: AdminServiceDeps) => ({
  async getDashboard(): Promise<DashboardData> {
    const [stats, activeShows, totalUser] = await Promise.all([
      adminRepository.getConfirmedBookingStats(),
      adminRepository.listUpcomingShows(deps.now()),
      usersRepository.count(),
    ]);
    return { ...stats, activeShows, totalUser };
  },

  getUpcomingShows(): Promise<AdminShow[]> {
    return adminRepository.listUpcomingShows(deps.now());
  },

  getAllBookings(): Promise<AdminBooking[]> {
    return adminRepository.listAllBookings();
  },
});

export const adminService = createAdminService({ now: () => new Date() });

