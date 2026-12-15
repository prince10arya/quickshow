/**
 * Structured Booking Flow Context.
 * The AI agent and the stream handler track this explicit state rather than relying purely on unstructured
 * conversational text.
 */

export const BOOKING_FLOW_STATUS = {
  DISCOVERING: 'DISCOVERING',
  SHOW_SELECTED: 'SHOW_SELECTED',
  SEATS_SELECTED: 'SEATS_SELECTED',
  AWAITING_CONFIRMATION: 'AWAITING_CONFIRMATION',
  SEATS_HELD: 'SEATS_HELD',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
  FAILED: 'FAILED',
} as const;

export type BookingFlowStatus = (typeof BOOKING_FLOW_STATUS)[keyof typeof BOOKING_FLOW_STATUS];

export interface BookingContextData {
  movieId: string | null;
  movieTitle: string | null;
  showId: string | null;
  theaterId: string;
  seatIds: string[];
  ticketCount: number;
  reservationId: string | null;
  paymentId: string | null;
  bookingId: string | null;
  totalAmount: number;
  status: BookingFlowStatus;
  expiresAt: string | null;
}

export class BookingContext implements BookingContextData {
  movieId: string | null;
  movieTitle: string | null;
  showId: string | null;
  theaterId: string;
  seatIds: string[];
  ticketCount: number;
  reservationId: string | null;
  paymentId: string | null;
  bookingId: string | null;
  totalAmount: number;
  status: BookingFlowStatus;
  expiresAt: string | null;

  constructor(initial: Partial<BookingContextData> = {}) {
    this.movieId = initial.movieId || null;
    this.movieTitle = initial.movieTitle || null;
    this.showId = initial.showId || null;
    this.theaterId = initial.theaterId || 'QuickShow Cinema Main';
    this.seatIds = Array.isArray(initial.seatIds) ? [...initial.seatIds] : [];
    this.ticketCount = initial.ticketCount || 0;
    this.reservationId = initial.reservationId || null;
    this.paymentId = initial.paymentId || null;
    this.bookingId = initial.bookingId || null;
    this.totalAmount = initial.totalAmount || 0;
    this.status = initial.status || BOOKING_FLOW_STATUS.DISCOVERING;
    this.expiresAt = initial.expiresAt || null;
  }

  update(delta: Partial<BookingContextData> = {}): this {
    Object.assign(this, delta);
    return this;
  }

  toJSON(): BookingContextData {
    return {
      movieId: this.movieId,
      movieTitle: this.movieTitle,
      showId: this.showId,
      theaterId: this.theaterId,
      seatIds: this.seatIds,
      ticketCount: this.ticketCount,
      reservationId: this.reservationId,
      paymentId: this.paymentId,
      bookingId: this.bookingId,
      totalAmount: this.totalAmount,
      status: this.status,
      expiresAt: this.expiresAt,
    };
  }
}
