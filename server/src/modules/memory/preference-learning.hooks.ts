import { logger } from '../../config/logger.js';
import { globalEventBus, type EventBus } from '../../events/event-bus.js';
import { preferenceLearningService, type PreferenceLearningService } from './preference-learning.service.js';

const inFlight = new Set<Promise<unknown>>();

/** Resolves when every learning run started so far has finished. For tests and graceful shutdown. */
export const whenLearningIdle = async (): Promise<void> => {
  await Promise.allSettled([...inFlight]);
};

/**
 * Lets a confirmed booking teach the system. The handler returns at once: learning runs in the background, so a slow or
 * failing learning step can never delay or fail the booking. A missed one is repaired by the nightly reconciliation.
 */
export const registerPreferenceLearning = (
  bus: EventBus = globalEventBus,
  learner: Pick<PreferenceLearningService, 'learnFromBooking'> = preferenceLearningService
): (() => void) =>
  bus.subscribe('BookingConfirmed', (event) => {
    const run = learner
      .learnFromBooking(event.payload.bookingId)
      .catch((error: unknown) =>
        logger.warn(`[Server:Memory] booking_learning_failed | booking: ${event.payload.bookingId} | ${error instanceof Error ? error.message : String(error)}`)
      )
      .finally(() => inFlight.delete(run));
    inFlight.add(run);
  });
