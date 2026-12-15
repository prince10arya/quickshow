import type { Request, RequestHandler, Response } from 'express';
import type Stripe from 'stripe';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { isApiError } from '../../utils/api-error.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { idempotencyService } from '../idempotency/idempotency.service.js';
import { bookingService } from './bookings.service.js';
import { getStripe } from './stripe-gateway.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Webhook events are deduplicated under their own namespace so they never clash with client keys. */
const eventKey = (eventId: string): string => `stripe:${eventId}`;

const readBookingId = (session: Stripe.Checkout.Session): string | null => {
  const bookingId = session.metadata?.bookingId;
  return bookingId && UUID_PATTERN.test(bookingId) ? bookingId : null;
};

/** Returns an error message when the event is malformed (answered with 400), otherwise null. */
const processEvent = async (event: Stripe.Event): Promise<string | null> => {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      if (session.payment_status !== 'paid') {
        logger.info(`[webhook] checkout.session.completed with payment_status=${session.payment_status}; awaiting async confirmation.`);
        return null;
      }
      const bookingId = readBookingId(session);
      if (!bookingId) {
        logger.warn(`[webhook] checkout.session.completed missing a valid bookingId in metadata: ${session.id}`);
        return 'Booking ID not found in metadata.';
      }
      await bookingService.confirmBooking(bookingId, {
        sessionId: session.id,
        eventId: event.id,
        paymentStatus: session.payment_status,
      });
      logger.info(`[webhook] Booking ${bookingId} confirmed via Stripe webhook.`);
      return null;
    }

    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object;
      const bookingId = readBookingId(session);
      if (!bookingId) return null;
      await bookingService.confirmBooking(bookingId, { sessionId: session.id, eventId: event.id, asyncPayment: true });
      logger.info(`[webhook] Async payment succeeded. Booking ${bookingId} confirmed.`);
      return null;
    }

    case 'checkout.session.expired': {
      const bookingId = readBookingId(event.data.object);
      if (!bookingId) return null;
      await bookingService.failBooking(bookingId, 'STRIPE_SESSION_EXPIRED');
      logger.info(`[webhook] Seats released for expired session. bookingId: ${bookingId}`);
      return null;
    }

    default:
      logger.info(`[webhook] Unhandled event type: ${event.type}`);
      return null;
  }
};

/** Mounted with `express.raw` at /api/stripe so the signature can be verified. */
export const stripeWebhookHandler: RequestHandler = asyncHandler(async (req: Request, res: Response) => {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET;
  if (!env.STRIPE_SECRET_KEY || !webhookSecret) {
    logger.warn('[webhook] Stripe credentials missing in environment.');
    res.status(200).json({ received: true, simulated: true });
    return;
  }

  let event: Stripe.Event;
  try {
    const signature = req.headers['stripe-signature'];
    event = getStripe().webhooks.constructEvent(req.body as Buffer, signature ?? '', webhookSecret);
  } catch (error) {
    res.status(400).send(`Webhook Error: ${error instanceof Error ? error.message : 'invalid payload'}`);
    return;
  }

  // Idempotency on the Stripe event id: Stripe retries deliveries.
  const key = eventKey(event.id);
  const acquisition = await idempotencyService.acquire(key, event.type);
  if (acquisition.status !== 'NEW') {
    logger.info(`[webhook] Event ${event.id} (${event.type}) already processed or in progress. Deduplicated.`);
    res.status(200).json({ received: true, deduplicated: true });
    return;
  }

  try {
    const problem = await processEvent(event);
    if (problem) {
      await idempotencyService.abort(key);
      res.status(400).send(problem);
      return;
    }
    await idempotencyService.complete(key, 200, { received: true });
    res.status(200).json({ received: true });
  } catch (error) {
    // A 409 is permanent (for example the seats were taken): retrying cannot help, so acknowledge it.
    if (isApiError(error) && error.statusCode === 409) {
      logger.error(`[webhook] Event ${event.id} could not be applied and needs manual review: ${error.message}`);
      await idempotencyService.complete(key, 200, { received: true, needsReview: true });
      res.status(200).json({ received: true });
      return;
    }
    logger.error('[webhook] Processing error:', error instanceof Error ? error.message : error);
    await idempotencyService.abort(key);
    res.status(500).send('Internal server error');
  }
});
