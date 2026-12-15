import { Router } from 'express';
import { protectAdmin } from '../../middlewares/auth.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { adminController } from './admin.controller.js';

export const adminRouter = Router();

adminRouter.get('/is-admin', protectAdmin, adminController.isAdmin);
adminRouter.get('/dashboard', protectAdmin, asyncHandler(adminController.getDashboard));
adminRouter.get('/all-shows', protectAdmin, asyncHandler(adminController.getAllShows));
adminRouter.get('/all-bookings', protectAdmin, asyncHandler(adminController.getAllBookings));
