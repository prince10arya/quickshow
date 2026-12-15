import { CHAT_CONFIG } from '../config/chat.config.js';

export const SEAT_ROWS = 10;
export const SEATS_PER_ROW = 9;
export const TOTAL_SEATS = SEAT_ROWS * SEATS_PER_ROW;
/** Seat ids look like `A1`..`J9`. */
export const SEAT_ID_PATTERN = /^[A-J][1-9]$/;

export const seatIds = (): string[][] =>
  Array.from({ length: SEAT_ROWS }, (_, row) =>
    Array.from({ length: SEATS_PER_ROW }, (_, index) => `${String.fromCharCode(65 + row)}${index + 1}`)
  );

/** First run of `ticketCount` free seats in a single row, or `[]` when none exists. */
export const findContiguousSeats = (occupiedSeats: readonly string[], ticketCount: number): string[] => {
  if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > CHAT_CONFIG.MAX_TICKETS) return [];

  const occupied = new Set(occupiedSeats);
  for (const row of seatIds()) {
    for (let start = 0; start <= row.length - ticketCount; start += 1) {
      const group = row.slice(start, start + ticketCount);
      if (group.every((seat) => !occupied.has(seat))) return group;
    }
  }
  return [];
};

export const areContiguousSeats = (seats: readonly string[]): boolean => {
  const sorted = [...seats].sort();
  const [first] = sorted;
  if (first === undefined) return false;
  const row = first[0];
  return sorted.every((seat, index) => {
    const previous = sorted[index - 1];
    return seat[0] === row && (previous === undefined || Number(seat.slice(1)) === Number(previous.slice(1)) + 1);
  });
};

export interface SeatAvailabilityStats {
  totalSeats: number;
  occupiedCount: number;
  availableCount: number;
  isHouseFull: boolean;
}

export const getSeatAvailabilityStats = (occupiedSeats: readonly string[]): SeatAvailabilityStats => {
  const occupiedCount = new Set(occupiedSeats).size;
  const availableCount = Math.max(0, TOTAL_SEATS - occupiedCount);
  return {
    totalSeats: TOTAL_SEATS,
    occupiedCount,
    availableCount,
    isHouseFull: availableCount === 0,
  };
};
