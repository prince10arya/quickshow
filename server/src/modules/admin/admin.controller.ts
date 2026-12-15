import type { Request, Response } from 'express';
import { adminService } from './admin.service.js';

export const adminController = {
  isAdmin(_req: Request, res: Response) {
    res.json({ success: true, isAdmin: true });
  },

  async getDashboard(_req: Request, res: Response) {
    const dashboardData = await adminService.getDashboard();
    res.status(200).json({ success: true, dashboardData });
  },

  async getAllShows(_req: Request, res: Response) {
    const shows = await adminService.getUpcomingShows();
    res.status(200).json({ success: true, shows });
  },

  async getAllBookings(_req: Request, res: Response) {
    const bookings = await adminService.getAllBookings();
    res.status(200).json({ success: true, bookings });
  },
};
