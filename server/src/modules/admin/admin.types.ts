import type { BookingListItem } from '../users/booking-projection.js';
import type { ShowResponse } from '../shows/shows.types.js';
import type { UserRole } from '../users/users.types.js';

/** Show with the seats already sold: `{ A1: '<userId>' }`. */
export interface AdminShow extends ShowResponse {
  occupiedSeats: Record<string, string>;
}

export interface BookingUser {
  _id: string;
  name: string;
  email: string;
  image: string;
  role: UserRole;
}

export interface AdminBooking extends Omit<BookingListItem, 'user'> {
  user: BookingUser;
  /** Alias of `bookedSeates`, read by the admin bookings table. */
  bookedSeats: string[];
}

export interface DashboardData {
  totalBooking: number;
  totalRevenue: number;
  activeShows: AdminShow[];
  totalUser: number;
}
