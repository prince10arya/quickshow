import { inngest } from '../config/inngest.js';
import { sessionsService } from '../modules/auth/sessions.service.js';
import { bookingSessionService } from '../modules/booking-sessions/booking-session.service.js';
import { expireStaleBookings } from '../modules/bookings/bookings.service.js';
import { idempotencyService } from '../modules/idempotency/idempotency.service.js';
import { expireStaleReservations } from '../modules/reservations/reservations.service.js';

/**
 * Postgres has no TTL indexes, so expiry is a scheduled sweep instead.
 * Reads already expire stale rows lazily; these jobs tidy up rows nobody reads.
 */
const EVERY_MINUTE = '* * * * *';

const sweepExpired = inngest.createFunction(
  { id: 'sweep-expired-bookings-reservations-sessions' },
  { cron: EVERY_MINUTE },
  async () => {
    const [bookings, reservations, sessions] = await Promise.all([
      expireStaleBookings(),
      expireStaleReservations(),
      bookingSessionService.expireStaleSessions(),
    ]);
    return { bookings, reservations, sessions };
  }
);

const purgeIdempotencyKeys = inngest.createFunction(
  { id: 'purge-expired-idempotency-keys' },
  { cron: '0 * * * *' },
  async () => ({ purged: await idempotencyService.purgeExpired() })
);

const purgeLoginSessions = inngest.createFunction(
  { id: 'purge-expired-login-sessions' },
  { cron: '0 * * * *' },
  async () => ({ purged: await sessionsService.purgeExpired() })
);

export const functions = [sweepExpired, purgeIdempotencyKeys, purgeLoginSessions];
