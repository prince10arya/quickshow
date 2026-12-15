import { randomUUID } from 'node:crypto';
import type { DomainEventMap, DomainEventName } from './domain-events.js';

/**
 * Standard domain event contract. Every event emitted during a state transition has this shape.
 * `N` narrows `name` and `payload` together, so `DomainEvent<'BookingFailed'>` has a typed payload.
 */
export class DomainEvent<N extends DomainEventName = DomainEventName> {
  public readonly id: string = randomUUID();
  public readonly timestamp: string = new Date().toISOString();
  public readonly correlationId: string;

  constructor(
    public readonly name: N,
    public readonly aggregateId: string,
    public readonly payload: DomainEventMap[N],
    correlationId: string | null = null
  ) {
    this.correlationId = correlationId ?? randomUUID();
  }
}

/** Union of every event: narrowing on `event.name` narrows `event.payload`. */
export type AnyDomainEvent = { [N in DomainEventName]: DomainEvent<N> }[DomainEventName];

export const createDomainEvent = <N extends DomainEventName>(
  name: N,
  aggregateId: string,
  payload: DomainEventMap[N],
  correlationId: string | null = null
): DomainEvent<N> => new DomainEvent(name, aggregateId, payload, correlationId);
