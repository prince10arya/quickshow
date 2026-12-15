import type { BookingStatus } from './booking-state-machine.js';

export interface BookingRecord {
  id: string;
  userId: string;
  showId: string;
  seatIds: string[];
  amount: number;
  status: BookingStatus;
  paymentLink: string | null;
  expiresAt: Date | null;
  /** Kept for API compatibility: `status === 'CONFIRMED'`. */
  isPaid: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateBookingRecordInput {
  userId: string;
  showId: string;
  seatIds: string[];
  amount: number;
  expiresAt: Date;
}

export interface CreateBookingInput {
  userId: string;
  showId: string;
  selectedSeats: string[];
  reservationId?: string | null;
  /** Browser origin, used for payment redirect URLs. */
  origin?: string;
}

/** Response of `POST /api/bookings/create`. */
export interface CreateBookingResult {
  success: true;
  bookingId: string;
  url: string;
  /** Present (true) when the payment page is the built-in dummy one. */
  dummy?: true;
}

export interface PaymentDetails {
  provider?: string;
  sessionId?: string;
  eventId?: string;
  paymentStatus?: string;
  asyncPayment?: boolean;
}

export interface ConfirmBookingResult {
  success: true;
  booking: BookingRecord;
  alreadyConfirmed?: true;
}

/** The booking that expired, with what is needed to release its holds. */
export type ExpiredBooking = Pick<BookingRecord, 'id' | 'userId' | 'showId' | 'seatIds'>;

export interface CheckoutSessionInput {
  bookingId: string;
  showId: string;
  reservationId: string;
  productName: string;
  /** Total in the major currency unit (for example euros). */
  amount: number;
  origin: string;
  expiresInSeconds: number;
}

/** The payment provider boundary. Stripe in production, a fake in tests. */
export interface PaymentGateway {
  createCheckoutSession(input: CheckoutSessionInput): Promise<{ url: string }>;
}
