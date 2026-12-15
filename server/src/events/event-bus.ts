import { logger } from '../config/logger.js';
import type { DomainEvent } from './domain-event.js';
import type { DomainEventName } from './domain-events.js';

export type EventHandler<N extends DomainEventName> = (event: DomainEvent<N>) => Promise<void> | void;
export type Unsubscribe = () => void;

/** Decoupled pub/sub for domain events. */
export interface EventBus {
  subscribe<N extends DomainEventName>(name: N, handler: EventHandler<N>): Unsubscribe;
  unsubscribe<N extends DomainEventName>(name: N, handler: EventHandler<N>): void;
  publish<N extends DomainEventName>(event: DomainEvent<N>): Promise<void>;
}

export class InMemoryEventBus implements EventBus {
  /**
   * Handler sets keyed by event name. The Map cannot express "this key holds handlers for exactly
   * this event", so `handlersFor` is the single place that narrows the set to the event's type.
   */
  private readonly handlers = new Map<DomainEventName, Set<unknown>>();

  private handlersFor<N extends DomainEventName>(name: N): Set<EventHandler<N>> | undefined {
    return this.handlers.get(name) as Set<EventHandler<N>> | undefined;
  }

  subscribe<N extends DomainEventName>(name: N, handler: EventHandler<N>): Unsubscribe {
    const set = this.handlersFor(name) ?? new Set<EventHandler<N>>();
    set.add(handler);
    this.handlers.set(name, set);
    return () => this.unsubscribe(name, handler);
  }

  unsubscribe<N extends DomainEventName>(name: N, handler: EventHandler<N>): void {
    const set = this.handlersFor(name);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) this.handlers.delete(name);
  }

  /**
   * Runs every subscriber of the event. A throwing subscriber never fails the publisher
   * or the other subscribers; the error is logged.
   */
  async publish<N extends DomainEventName>(event: DomainEvent<N>): Promise<void> {
    const set = this.handlersFor(event.name);
    if (!set || set.size === 0) return;

    const tasks = Array.from(set).map(async (handler) => {
      try {
        await handler(event);
      } catch (error) {
        logger.error(
          `[EventBus] Error in subscriber for "${event.name}" (aggregate ${event.aggregateId}):`,
          error instanceof Error ? error.message : error
        );
      }
    });
    await Promise.allSettled(tasks);
  }

  /** Removes every handler (used between tests). */
  clear(): void {
    this.handlers.clear();
  }
}

export const globalEventBus = new InMemoryEventBus();
