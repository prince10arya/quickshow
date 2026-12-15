/**
 * Every domain event the system emits, mapped to its payload.
 * Add a new event here and the bus, `createDomainEvent` and subscribers pick up the type automatically.
 */
export interface DomainEventMap {
  ReservationHeld: {
    reservationId: string;
    userId: string;
    showId: string;
    seatIds: string[];
    amount: number;
    expiresAt: string;
  };
  ReservationCancelled: {
    reservationId: string;
    userId: string;
    showId: string;
    seatIds: string[];
  };
  ReservationExpired: {
    reservationId: string;
    showId: string;
    seatIds: string[];
  };
  BookingConfirmed: {
    bookingId: string;
    userId: string;
    showId: string;
    seats: string[];
    amount: number;
    paymentDetails: Record<string, unknown>;
  };
  BookingFailed: {
    bookingId: string;
    showId: string;
    seats: string[];
    reason: string;
  };
}

export type DomainEventName = keyof DomainEventMap;
