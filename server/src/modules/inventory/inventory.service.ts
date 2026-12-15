import { ApiError } from '../../utils/api-error.js';
import { inventoryRepository } from './inventory.repository.js';
import { seatHoldStore, type SeatHoldStore } from './seat-hold-store.js';
import {
  ALL_SEAT_IDS,
  DEFAULT_HOLD_TTL_MS,
  type HoldSeatsInput,
  type HoldSeatsResult,
  type ShowPricing,
} from './inventory.types.js';

const ALL_SEATS_FLAT: readonly string[] = ALL_SEAT_IDS.flat();

export class InventoryService {
  constructor(
    private readonly repo = inventoryRepository,
    private readonly holds: SeatHoldStore = seatHoldStore
  ) {}

  /** Show facts (price, movie title). Throws 404 when the show does not exist. */
  async getShowOrThrow(showId: string): Promise<ShowPricing> {
    const show = await this.repo.findShow(showId);
    if (!show) throw ApiError.of('SHOW_NOT_FOUND', { message: `Show not found with ID ${showId}` });
    return show;
  }

  /** Durable occupied seats (`show_seats` rows) merged with live in-memory holds. */
  async getOccupiedSeats(showId: string): Promise<string[]> {
    await this.getShowOrThrow(showId);
    const durable = await this.repo.listOccupiedSeatIds(showId);
    const combined = new Set(durable);
    for (const seatId of this.holds.listHeldSeatIds(showId)) combined.add(seatId);
    return ALL_SEATS_FLAT.filter((seatId) => combined.has(seatId));
  }

  /** True when every seat is free of both durable bookings and live holds. */
  async checkSeatsAvailability(showId: string, seatIds: readonly string[]): Promise<boolean> {
    const show = await this.repo.findShow(showId);
    if (!show) return false;
    const durable = new Set(await this.repo.listOccupiedSeatIds(showId));
    return seatIds.every((seatId) => !durable.has(seatId) && !this.holds.isSeatHeld(showId, seatId));
  }

  /** First run of `ticketCount` adjacent free seats in one row, or an empty array. */
  async suggestContiguousSeats(showId: string, ticketCount: number): Promise<string[]> {
    if (!Number.isInteger(ticketCount) || ticketCount < 1) return [];
    const occupied = new Set(await this.getOccupiedSeats(showId));
    for (const row of ALL_SEAT_IDS) {
      for (let start = 0; start <= row.length - ticketCount; start += 1) {
        const group = row.slice(start, start + ticketCount);
        if (group.every((seatId) => !occupied.has(seatId))) return [...group];
      }
    }
    return [];
  }

  /** Atomically holds seats: refuses booked seats (409) and seats held by someone else (409). */
  async holdSeats({
    showId,
    seatIds,
    reservationId,
    userId,
    ttlMs = DEFAULT_HOLD_TTL_MS,
  }: HoldSeatsInput): Promise<HoldSeatsResult> {
    await this.getShowOrThrow(showId);

    const durable = new Set(await this.repo.listOccupiedSeatIds(showId));
    for (const seatId of seatIds) {
      if (durable.has(seatId)) throw ApiError.of('SEAT_ALREADY_BOOKED', { message: `Seat ${seatId} is already booked.` });
    }

    const result = await this.holds.holdSeatsAtomic(showId, seatIds, reservationId, userId, ttlMs);
    if (!result.success) {
      throw ApiError.of('SEAT_UNAVAILABLE', {
        message: `Seat ${result.conflictedSeat} is currently held by another customer. Please select another seat.`,
      });
    }

    return { success: true, heldSeats: result.heldSeats, expiresAt: new Date(Date.now() + ttlMs) };
  }

  async releaseHeldSeats(input: { showId: string; seatIds: readonly string[]; reservationId: string }): Promise<void> {
    await this.holds.releaseSeats(input.showId, input.seatIds, input.reservationId);
  }

  /** Releases the live holds a user owns on these seats (after a booking is paid or fails). */
  releaseSeatsOwnedBy(showId: string, seatIds: readonly string[], userId: string): void {
    this.holds.releaseSeatsOwnedBy(showId, seatIds, userId);
  }
}

export const inventoryService = new InventoryService();
