import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { createDomainEvent } from '../../events/domain-event.js';
import { globalEventBus, type EventBus } from '../../events/event-bus.js';
import { ApiError } from '../../utils/api-error.js';
import { inventoryService, type InventoryService } from '../inventory/inventory.service.js';
import { reservationService, type ReservationService } from '../reservations/reservations.service.js';
import { reservationsRepository } from '../reservations/reservations.repository.js';
import { assertBookingTransition, isOpenBookingStatus } from './booking-state-machine.js';
import { bookingsRepository, isUniqueViolation } from './bookings.repository.js';
import { stripeGateway } from './stripe-gateway.js';
import type {
  BookingRecord,
  ConfirmBookingResult,
  CreateBookingInput,
  CreateBookingResult,
  PaymentDetails,
  PaymentGateway,
} from './bookings.types.js';

const PAYMENT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_ORIGIN = 'http://localhost:5173';

export class BookingService {
  constructor(
    private readonly repo = bookingsRepository,
    private readonly reservations: ReservationService = reservationService,
    private readonly inventory: InventoryService = inventoryService,
    private readonly payments: PaymentGateway = stripeGateway,
    private readonly events: EventBus = globalEventBus
  ) {}

  /** Creates a booking from the requested seats or from an existing reservation hold, then starts payment. */
  async createBooking({
    userId,
    showId,
    selectedSeats,
    reservationId = null,
    origin = DEFAULT_ORIGIN,
  }: CreateBookingInput): Promise<CreateBookingResult> {
    if (!userId) throw ApiError.of('UNAUTHORIZED');
    if (!showId) throw ApiError.of('VALIDATION_FAILED', { message: 'Show ID is required' });
    if (!Array.isArray(selectedSeats) || selectedSeats.length === 0) {
      throw ApiError.of('VALIDATION_FAILED', { message: 'At least one seat must be selected' });
    }

    const show = await this.inventory.getShowOrThrow(showId);

    let activeReservationId: string;
    let createdReservation = false;
    if (reservationId) {
      activeReservationId = await this.assertUsableReservation(reservationId, userId, showId, selectedSeats);
    } else {
      const reservation = await this.reservations.holdSeats({
        userId,
        showId,
        seatIds: selectedSeats,
        ttlMs: PAYMENT_TIMEOUT_MS,
      });
      activeReservationId = reservation._id;
      createdReservation = true;
    }

    const totalAmount = show.price * selectedSeats.length;
    let booking: BookingRecord;
    try {
      booking = await this.repo.insert({
        userId,
        showId,
        seatIds: selectedSeats,
        amount: totalAmount,
        expiresAt: new Date(Date.now() + PAYMENT_TIMEOUT_MS),
      });
    } catch (error) {
      if (createdReservation) await this.reservations.expireReservation(activeReservationId).catch(() => null);
      throw error;
    }

    try {
      const clientUrl = env.CLIENT_URL ?? origin;

      // Dummy payment, or no Stripe key configured (local development): use the built-in payment page.
      if (env.DUMMY_PAYMENT || !env.STRIPE_SECRET_KEY) {
        const url = `${clientUrl}/payment/${booking.id}`;
        await this.repo.attachPaymentLink(booking.id, url);
        return { success: true, bookingId: booking.id, url, dummy: true };
      }

      const session = await this.payments.createCheckoutSession({
        bookingId: booking.id,
        showId,
        reservationId: activeReservationId,
        productName: show.movieTitle ?? 'Cinema Ticket',
        amount: totalAmount,
        origin,
        expiresInSeconds: Math.floor(PAYMENT_TIMEOUT_MS / 1000),
      });
      await this.repo.attachPaymentLink(booking.id, session.url);
      return { success: true, bookingId: booking.id, url: session.url };
    } catch (error) {
      // Payment could not be started: do not leave the seats locked for the full timeout.
      await this.failBooking(booking.id, 'CHECKOUT_FAILED').catch((cleanupError: unknown) =>
        logger.error('[bookings] cleanup after a failed checkout also failed', cleanupError)
      );
      throw error;
    }
  }

  /**
   * Confirms a booking after the payment is captured. Idempotent: confirming a CONFIRMED booking
   * is a no-op. The status change and the `show_seats` insert happen in ONE transaction; the primary
   * key (show_id, seat_id) rejects a double booking with a 409 and nothing is written.
   */
  async confirmBooking(bookingId: string, paymentDetails: PaymentDetails = {}): Promise<ConfirmBookingResult> {
    let outcome: { booking: BookingRecord; alreadyConfirmed: boolean };
    try {
      outcome = await db.transaction(async (tx) => {
        const booking = await this.repo.findByIdForUpdate(bookingId, tx);
        if (!booking) throw ApiError.of('BOOKING_NOT_FOUND', { message: `Booking not found with ID ${bookingId}` });
        if (booking.status === 'CONFIRMED') return { booking, alreadyConfirmed: true };

        // PENDING means the payment link was not stored yet: walk both legal steps.
        let from = booking.status;
        if (from === 'PENDING') {
          assertBookingTransition('PENDING', 'PAYMENT_PENDING', bookingId);
          from = 'PAYMENT_PENDING';
        }
        assertBookingTransition(from, 'CONFIRMED', bookingId);

        await this.repo.insertShowSeats(booking, tx);
        const confirmed = await this.repo.updateStatus(bookingId, 'CONFIRMED', { clearPaymentLink: true }, tx);
        await reservationsRepository.transitionHeldOverlapping(
          { userId: booking.userId, showId: booking.showId, seatIds: booking.seatIds, status: 'CONFIRMED' },
          tx
        );
        return { booking: confirmed, alreadyConfirmed: false };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw ApiError.of('SEAT_ALREADY_BOOKED');
      }
      throw error;
    }

    const { booking } = outcome;
    if (outcome.alreadyConfirmed) return { success: true, booking, alreadyConfirmed: true };

    // The seats are durable now: the ephemeral hold is no longer needed.
    this.inventory.releaseSeatsOwnedBy(booking.showId, booking.seatIds, booking.userId);

    await this.events.publish(
      createDomainEvent('BookingConfirmed', booking.id, {
        bookingId: booking.id,
        userId: booking.userId,
        showId: booking.showId,
        seats: booking.seatIds,
        amount: booking.amount,
        paymentDetails: { ...paymentDetails },
      })
    );
    return { success: true, booking };
  }

  /**
   * Fails an unpaid booking: marks it FAILED, deletes any `show_seats` rows it owns, expires its
   * reservation and releases the hold. Does nothing for a paid or already finished booking.
   */
  async failBooking(bookingId: string, reason = 'PAYMENT_FAILED'): Promise<BookingRecord | null> {
    const failed = await db.transaction(async (tx) => {
      const booking = await this.repo.findByIdForUpdate(bookingId, tx);
      if (!booking || !isOpenBookingStatus(booking.status)) return null;

      assertBookingTransition(booking.status, 'FAILED', bookingId);
      await this.repo.deleteShowSeats(bookingId, tx);
      const updated = await this.repo.updateStatus(bookingId, 'FAILED', {}, tx);
      await reservationsRepository.transitionHeldOverlapping(
        { userId: booking.userId, showId: booking.showId, seatIds: booking.seatIds, status: 'EXPIRED' },
        tx
      );
      return updated;
    });
    if (!failed) return null;

    await this.announceFailure(failed, reason);
    return failed;
  }

  /**
   * Fails every PENDING / PAYMENT_PENDING booking whose payment window ran out, in one UPDATE over
   * the partial index. Returns how many were failed. Meant for a scheduler (Inngest cron).
   */
  async expireStaleBookings(): Promise<number> {
    const expired = await db.transaction(async (tx) => {
      const stale = await this.repo.failStale(tx);
      for (const booking of stale) {
        await reservationsRepository.transitionHeldOverlapping(
          { userId: booking.userId, showId: booking.showId, seatIds: booking.seatIds, status: 'EXPIRED' },
          tx
        );
      }
      return stale;
    });

    for (const booking of expired) {
      try {
        await this.announceFailure(booking, 'TIMEOUT');
      } catch (error) {
        logger.error(`[bookings] could not release expired booking ${booking.id}`, error);
      }
    }
    return expired.length;
  }

  /** A reservation passed explicitly must be the caller's, for this show and these seats, still HELD and in time. */
  private async assertUsableReservation(
    reservationId: string,
    userId: string,
    showId: string,
    seatIds: readonly string[]
  ): Promise<string> {
    const reservation = await this.reservations.getReservation(reservationId).catch((error: unknown) => {
      if (error instanceof ApiError && error.statusCode === 404) return null;
      throw error;
    });
    // Expired holds are swept away, so "missing" and "expired" mean the same thing to the user.
    if (!reservation || reservation.status === 'EXPIRED') throw ApiError.of('RESERVATION_EXPIRED');
    if (reservation.status !== 'HELD') throw ApiError.of('RESERVATION_NOT_HELD');
    const coversSeats = seatIds.every((seatId) => reservation.seatIds.includes(seatId));
    if (reservation.user !== userId || reservation.show._id !== showId || !coversSeats) {
      throw ApiError.of('RESERVATION_MISMATCH');
    }
    return reservation._id;
  }

  private async announceFailure(
    booking: Pick<BookingRecord, 'id' | 'userId' | 'showId' | 'seatIds'>,
    reason: string
  ): Promise<void> {
    this.inventory.releaseSeatsOwnedBy(booking.showId, booking.seatIds, booking.userId);
    await this.events.publish(
      createDomainEvent('BookingFailed', booking.id, {
        bookingId: booking.id,
        showId: booking.showId,
        seats: booking.seatIds,
        reason,
      })
    );
  }
}

export const bookingService = new BookingService();

/** Sweep entry point for schedulers. */
export const expireStaleBookings = (): Promise<number> => bookingService.expireStaleBookings();

/** Backward-compatible helper: release the seats of an unpaid booking. */
export const releaseSeats = async (bookingId: string): Promise<void> => {
  await bookingService.failBooking(bookingId, 'TIMEOUT');
};
