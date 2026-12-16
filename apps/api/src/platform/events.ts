// Domain events (invoice.created, payment.recorded, ...). Services call publishDomainEvent() after
// their database work succeeds. The publisher is pluggable: Phase 6 installs the Kafka publisher;
// until then (and in tests) events are kept in memory. Publishing is best-effort for REST changes:
// if the broker is down the business operation still succeeds (assignment Task 4.3).
import crypto from 'node:crypto';
import { getContext } from './context';
import { logger } from './logger';

export interface DomainEvent<T = Record<string, unknown>> {
  eventId: string;
  type: string;
  tenantId: string;
  requestId: string;
  occurredAt: string;
  version: 1;
  payload: T;
}

export type Publisher = (e: DomainEvent) => Promise<void>;

export const recentEvents: DomainEvent[] = [];
let publisher: Publisher = async (e) => { recentEvents.push(e); if (recentEvents.length > 200) recentEvents.shift(); };
export const setPublisher = (p: Publisher) => { publisher = p; };

export async function publishDomainEvent(type: string, payload: Record<string, unknown>): Promise<DomainEvent | null> {
  const ctx = getContext();
  if (!ctx?.tenantId) throw new Error('publishDomainEvent needs a tenant context');
  const event: DomainEvent = {
    eventId: crypto.randomUUID(), type, tenantId: ctx.tenantId, requestId: ctx.requestId,
    occurredAt: new Date().toISOString(), version: 1, payload,
  };
  try {
    await publisher(event);
    return event;
  } catch (err) {
    logger.warn({ err: (err as Error).message, type }, 'domain event not published (broker unavailable)');
    return null;
  }
}
