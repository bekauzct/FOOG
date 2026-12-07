/**
 * OUTBOX CONTRACT — write a domain event in the SAME transaction as the state change.
 * The worker's relay publishes unpublished rows (Redis pub/sub channel `chopon:events`) and marks published_at.
 * Consumers must be idempotent via processed_events(consumer, event_id).
 */
import type { Tx } from '../db/tx';
import { outboxEvents } from '../../db/schema';

export type DomainEventType =
  | 'AnimalPurchased' | 'AnimalFed' | 'AnimalProductGenerated' | 'AnimalHealthChanged'
  | 'InventoryReserved' | 'InventoryConsumed' | 'InventoryReceived'
  | 'MarketOrderCreated' | 'MarketTradeCompleted'
  | 'ShipmentCreated' | 'ShipmentDelivered'
  | 'UtilityConsumed' | 'UtilitySupplyInterrupted'
  | 'PaymentCompleted' | 'TickCompleted' | 'EconomyConfigActivated' | 'UserRegistered';

export interface EmitInput {
  type: DomainEventType;
  aggregate: string;
  aggregateId: string;
  orgId?: string | null;
  worldId?: string | null;
  gameTick?: bigint | null;
  payload: Record<string, unknown>;
}

/** JSON-safe payload (bigint -> string, Decimal -> string). */
export function jsonSafe(v: unknown): any {
  if (typeof v === 'bigint') return v.toString();
  if (v && typeof v === 'object') {
    if (typeof (v as any).toFixed === 'function' && (v as any).constructor?.name === 'Decimal') return (v as any).toString();
    if (Array.isArray(v)) return v.map(jsonSafe);
    if (v instanceof Date) return v.toISOString();
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonSafe(x)]));
  }
  return v;
}

export async function emit(tx: Tx, e: EmitInput): Promise<string> {
  const [row] = await tx
    .insert(outboxEvents)
    .values({
      eventType: e.type,
      aggregate: e.aggregate,
      aggregateId: e.aggregateId,
      orgId: e.orgId ?? null,
      worldId: e.worldId ?? null,
      gameTick: e.gameTick ?? null,
      payload: jsonSafe(e.payload),
    })
    .returning({ id: outboxEvents.id });
  return row.id;
}
