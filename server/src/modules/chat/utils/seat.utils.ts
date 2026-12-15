import { CHAT_CONFIG } from '../chat.config.js';

/** Seat code -> anything truthy when taken (the legacy `occupiedSeats` map). */
export type OccupiedSeats = Readonly<Record<string, unknown>>;

const ROWS = 10;
const SEATS_PER_ROW = 9;

export interface SeatAvailabilityStats {
  totalSeats: number;
  occupiedCount: number;
  availableCount: number;
  isHouseFull: boolean;
}

/** The auditorium grid: rows A..J, seats 1..9. */
export const seatIds = (): string[][] =>
  Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: SEATS_PER_ROW }, (_, index) => `${String.fromCharCode(65 + row)}${index + 1}`)
  );

/** First run of `ticketCount` adjacent free seats in one row, or [] when none / the count is out of range. */
export const findContiguousSeats = (occupiedSeats: OccupiedSeats = {}, ticketCount: number): string[] => {
  if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > CHAT_CONFIG.MAX_TICKETS) return [];

  for (const row of seatIds()) {
    for (let start = 0; start <= row.length - ticketCount; start += 1) {
      const group = row.slice(start, start + ticketCount);
      if (group.every((seat) => !occupiedSeats[seat])) return group;
    }
  }
  return [];
};

/** True when all seats share a row and their numbers are consecutive. */
export const areContiguousSeats = (seats: readonly string[]): boolean => {
  if (!Array.isArray(seats) || seats.length === 0) return false;
  const sorted = [...seats].sort();
  const row = (sorted[0] as string)[0];
  return sorted.every((seat, index) => {
    const previous = sorted[index - 1];
    return seat[0] === row && (previous === undefined || Number(seat.slice(1)) === Number(previous.slice(1)) + 1);
  });
};

export const getSeatAvailabilityStats = (occupiedSeats: OccupiedSeats | null = {}): SeatAvailabilityStats => {
  const totalSeats = ROWS * SEATS_PER_ROW;
  const occupiedCount = Object.keys(occupiedSeats ?? {}).length;
  const availableCount = Math.max(0, totalSeats - occupiedCount);
  return { totalSeats, occupiedCount, availableCount, isHouseFull: availableCount === 0 };
};
