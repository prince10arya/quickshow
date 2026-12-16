import { inngest } from '../config/inngest.js';
import { bookingSessionService } from '../modules/booking-sessions/booking-session.service.js';
import { expireStaleBookings } from '../modules/bookings/bookings.service.js';
import { recommendationEventRepository } from '../modules/memory/recommendation-event.repository.js';
import { preferenceLearningService } from '../modules/memory/preference-learning.service.js';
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

/** A suggestion with no booking after this long counts as ignored. */
const RECOMMENDATION_IGNORED_AFTER_DAYS = 7;

/** Decay moves scores with time, not only with bookings, so every inferred preference is recalculated once a night. */
const recalculatePreferences = inngest.createFunction(
  { id: 'recalculate-inferred-preferences' },
  { cron: '0 3 * * *' },
  async () => {
    const reconciled = await preferenceLearningService.reconcile();
    const learning = await preferenceLearningService.recalculateAll();
    const ignored = await recommendationEventRepository.expireStale(RECOMMENDATION_IGNORED_AFTER_DAYS);
    return { ...learning, reconciled, ignoredRecommendations: ignored };
  }
);

export const functions = [sweepExpired, purgeIdempotencyKeys, recalculatePreferences];
