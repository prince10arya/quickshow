/** Auditorium layout: rows A-J, seats 1-9. */
export const SEAT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;
export const SEATS_PER_ROW = 9;

export type SeatRow = (typeof SEAT_ROWS)[number];
export type SeatId = `${SeatRow}${number}`;

/** Every seat id in the auditorium, row by row. */
export const ALL_SEAT_IDS: readonly (readonly SeatId[])[] = SEAT_ROWS.map((row) =>
  Array.from({ length: SEATS_PER_ROW }, (_, index): SeatId => `${row}${index + 1}`)
);

export const SEAT_ID_PATTERN = /^[A-J][1-9]$/;
export const MAX_SEATS_PER_BOOKING = 5;
export const DEFAULT_HOLD_TTL_MS = 5 * 60 * 1000;

/** The show facts the booking and reservation flows need. */
export interface ShowPricing {
  id: string;
  price: number;
  movieTitle: string | null;
}

export interface HoldSeatsInput {
  showId: string;
  seatIds: string[];
  reservationId: string;
  userId: string;
  ttlMs?: number;
}

export interface HoldSeatsResult {
  success: true;
  heldSeats: string[];
  expiresAt: Date;
}
