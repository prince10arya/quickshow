import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { createDomainEvent } from '../../events/domain-event.js';
import { globalEventBus, type EventBus } from '../../events/event-bus.js';
import { ApiError } from '../../utils/api-error.js';
import { inventoryService, type InventoryService } from '../inventory/inventory.service.js';
import { DEFAULT_HOLD_TTL_MS, MAX_SEATS_PER_BOOKING } from '../inventory/inventory.types.js';
import { reservationsRepository } from './reservations.repository.js';
import type {
  HoldReservationSeatsInput,
  ReservationDetail,
  ReservationRecord,
} from './reservations.types.js';

export class ReservationService {
  constructor(
    private readonly repo = reservationsRepository,
    private readonly inventory: InventoryService = inventoryService,
    private readonly events: EventBus = globalEventBus
  ) {}

  /** Holds seats in memory and records a durable HELD reservation. */
  async holdSeats({
    userId,
    showId,
    seatIds,
    ttlMs = DEFAULT_HOLD_TTL_MS,
    idempotencyKey = null,
  }: HoldReservationSeatsInput): Promise<ReservationRecord> {
    if (!userId) throw ApiError.of('UNAUTHORIZED');
    if (!showId) throw ApiError.of('VALIDATION_FAILED', { message: 'Show ID is required' });
    if (!Array.isArray(seatIds) || seatIds.length === 0) throw ApiError.of('VALIDATION_FAILED', { message: 'At least one seat must be selected' });
    if (seatIds.length > MAX_SEATS_PER_BOOKING) {
      throw ApiError.of('SEAT_LIMIT_EXCEEDED', { message: `Cannot reserve more than ${MAX_SEATS_PER_BOOKING} seats per transaction` });
    }

    // A retry of the same client request returns the reservation it already created.
    if (idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(userId, idempotencyKey);
      if (existing?.status === 'HELD' && existing.expiresAt.getTime() > Date.now()) return existing;
    }

    const show = await this.inventory.getShowOrThrow(showId);
    const totalAmount = show.price * seatIds.length;
    const reservationId = randomUUID();

    const hold = await this.inventory.holdSeats({ showId, seatIds, reservationId, userId, ttlMs });

    let reservation: ReservationRecord;
    try {
      reservation = await this.repo.insert({
        id: reservationId,
        userId,
        showId,
        seatIds,
        amount: totalAmount,
        expiresAt: hold.expiresAt,
        idempotencyKey,
      });
    } catch (error) {
      await this.inventory.releaseHeldSeats({ showId, seatIds, reservationId });
      throw error;
    }

    await this.events.publish(
      createDomainEvent('ReservationHeld', reservation._id, {
        reservationId: reservation._id,
        userId,
        showId,
        seatIds,
        amount: totalAmount,
        expiresAt: hold.expiresAt.toISOString(),
      })
    );

    return reservation;
  }

  /**
   * Reads a reservation with its show. A HELD reservation whose hold ran out is reported (and
   * stored) as EXPIRED on the spot (lazy expiry). When `requesterId` is given it must own the reservation.
   */
  async getReservation(reservationId: string, requesterId?: string): Promise<ReservationDetail> {
    const reservation = await this.repo.findByIdWithShow(reservationId);
    if (!reservation) throw ApiError.of('RESERVATION_NOT_FOUND');
    if (requesterId && reservation.user !== requesterId) {
      throw ApiError.of('FORBIDDEN', { message: 'You do not have permission to view this reservation' });
    }

    if (reservation.status === 'HELD' && reservation.expiresAt.getTime() <= Date.now()) {
      await this.expireReservation(reservationId);
      return { ...reservation, status: 'EXPIRED' };
    }
    return reservation;
  }

  /** Cancels a HELD reservation and releases its seats. */
  async cancelReservation(reservationId: string, userId: string): Promise<ReservationRecord> {
    const reservation = await this.repo.findById(reservationId);
    if (!reservation) throw ApiError.of('RESERVATION_NOT_FOUND');
    if (reservation.user !== userId) throw ApiError.of('FORBIDDEN', { message: 'You do not have permission to cancel this reservation' });
    if (reservation.status !== 'HELD') throw ApiError.of('INVALID_STATE_TRANSITION', { message: `Cannot cancel reservation in ${reservation.status} state` });

    const cancelled = await this.repo.transitionFromHeld(reservationId, 'CANCELLED');
    if (!cancelled) throw ApiError.of('RESERVATION_NOT_HELD');

    await this.inventory.releaseHeldSeats({
      showId: cancelled.show,
      seatIds: cancelled.seatIds,
      reservationId: cancelled._id,
    });
    await this.events.publish(
      createDomainEvent('ReservationCancelled', cancelled._id, {
        reservationId: cancelled._id,
        userId,
        showId: cancelled.show,
        seatIds: cancelled.seatIds,
      })
    );
    return cancelled;
  }

  /** Marks one HELD reservation EXPIRED and releases its seats. Returns null when it was not HELD. */
  async expireReservation(reservationId: string): Promise<ReservationRecord | null> {
    const expired = await this.repo.transitionFromHeld(reservationId, 'EXPIRED');
    if (!expired) return null;
    await this.announceExpired({ id: expired._id, showId: expired.show, seatIds: expired.seatIds });
    return expired;
  }

  private async announceExpired(reservation: { id: string; showId: string; seatIds: string[] }): Promise<void> {
    await this.inventory.releaseHeldSeats({
      showId: reservation.showId,
      seatIds: reservation.seatIds,
      reservationId: reservation.id,
    });
    await this.events.publish(
      createDomainEvent('ReservationExpired', reservation.id, {
        reservationId: reservation.id,
        showId: reservation.showId,
        seatIds: reservation.seatIds,
      })
    );
  }

  /**
   * Sweeps every HELD reservation whose hold ran out: one UPDATE over the partial index, then
   * releases the in-memory holds. Returns how many were expired. Schedule it (for example with
   * an Inngest cron); correctness does not depend on it because reads expire lazily.
   */
  async expireStaleReservations(): Promise<number> {
    const expired = await this.repo.expireStale();
    for (const reservation of expired) {
      try {
        await this.announceExpired(reservation);
      } catch (error) {
        logger.error(`[reservations] could not release expired reservation ${reservation.id}`, error);
      }
    }
    return expired.length;
  }
}

export const reservationService = new ReservationService();

/** Sweep entry point for schedulers. */
export const expireStaleReservations = (): Promise<number> => reservationService.expireStaleReservations();
