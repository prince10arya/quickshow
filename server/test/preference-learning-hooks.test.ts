import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
const { registerPreferenceLearning, whenLearningIdle } = await import('../src/modules/memory/preference-learning.hooks.js');
const { InMemoryEventBus } = await import('../src/events/event-bus.js');
const { createDomainEvent } = await import('../src/events/domain-event.js');

const confirmed = (bookingId: string) =>
  createDomainEvent('BookingConfirmed', bookingId, { bookingId, userId: 'u', showId: 's', seats: ['A1'], amount: 1, paymentDetails: {} });
const result = { recorded: 0, skipped: null, preferences: [] };

describe('registerPreferenceLearning', () => {
  it('learns from a confirmed booking without making the publisher wait', async () => {
    const bus = new InMemoryEventBus();
    let release: () => void = () => undefined;
    const seen: string[] = [];
    registerPreferenceLearning(bus, {
      learnFromBooking: (id) => {
        seen.push(id);
        return new Promise((resolve) => (release = () => resolve(result)));
      },
    });

    await bus.publish(confirmed('b1')); // returns although learning has not finished
    assert.deepEqual(seen, ['b1']);
    let idle = false;
    const waiting = whenLearningIdle().then(() => (idle = true));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(idle, false);
    release();
    await waiting;
    assert.equal(idle, true);
  });

  it('a failing learner never fails the booking event', async () => {
    const bus = new InMemoryEventBus();
    registerPreferenceLearning(bus, {
      learnFromBooking: async () => {
        throw new Error('db down');
      },
    });
    await assert.doesNotReject(bus.publish(confirmed('b2')));
    await assert.doesNotReject(whenLearningIdle());
  });

  it('stops listening once unsubscribed', async () => {
    const bus = new InMemoryEventBus();
    const seen: string[] = [];
    const off = registerPreferenceLearning(bus, { learnFromBooking: async (id) => (seen.push(id), result) });
    off();
    await bus.publish(confirmed('b3'));
    assert.deepEqual(seen, []);
  });
});
