import Stripe from 'stripe';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/api-error.js';
import type { CheckoutSessionInput, PaymentGateway } from './bookings.types.js';

/** Stripe rejects Checkout Sessions that expire in under 30 minutes. */
const STRIPE_MIN_SESSION_SECONDS = 30 * 60;

let client: Stripe | null = null;

/** Lazily built Stripe client. Throws 503 when no secret key is configured. */
export const getStripe = (): Stripe => {
  if (!env.STRIPE_SECRET_KEY) throw ApiError.of('PAYMENTS_UNAVAILABLE');
  client ??= new Stripe(env.STRIPE_SECRET_KEY);
  return client;
};

export const stripeGateway: PaymentGateway = {
  async createCheckoutSession(input: CheckoutSessionInput): Promise<{ url: string }> {
    const session = await getStripe().checkout.sessions.create({
      success_url: `${input.origin}/loading/my-bookings`,
      cancel_url: `${input.origin}/my-bookings`,
      line_items: [
        {
          price_data: {
            currency: 'eur',
            product_data: { name: input.productName },
            unit_amount: Math.round(input.amount * 100),
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      metadata: { bookingId: input.bookingId, showId: input.showId, reservationId: input.reservationId },
      expires_at: Math.floor(Date.now() / 1000) + Math.max(input.expiresInSeconds, STRIPE_MIN_SESSION_SECONDS),
    });
    if (!session.url) throw ApiError.of('PAYMENT_PROVIDER_ERROR', { message: 'The payment provider did not return a checkout page.' });
    return { url: session.url };
  },
};
