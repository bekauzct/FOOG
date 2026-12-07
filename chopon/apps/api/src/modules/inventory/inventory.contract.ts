/**
 * INVENTORY CONTRACT — shared by all modules. Owner: inventory module.
 * Quantities are decimal.js Decimal (never JS number for persisted math).
 * Products are referenced by id; use CatalogApi.productBySku to resolve.
 */
import type { Decimal } from '../../common/money';
import type { Tx } from '../../common/db/tx';

export type Qty = Decimal;

export interface ReceiveInput {
  orgId: string;
  warehouseId: string;
  productId: string;
  quantity: Qty; // > 0
  costBasis: bigint; // total tiyin for this quantity
  quality?: number; // 0..100, default 100
  producedTick: bigint;
  expiresTick?: bigint | null; // if omitted and product has shelfLifeTicks => producedTick + shelfLife
  reason: 'genesis' | 'purchase' | 'trade_in' | 'production_in' | 'animal_product' | 'shipment_in' | 'adjustment';
  sourceType?: string;
  sourceId?: string;
  gameTick?: bigint;
  /** 'genesis' is only allowed when the org kind is 'system' or 'npc' (enforced). */
}

export interface ReserveInput {
  orgId: string;
  warehouseId: string;
  productId: string;
  quantity: Qty;
  minQuality?: number;
  strategy?: 'FEFO' | 'FIFO'; // default FEFO (falls back to FIFO for non-perishables)
  holderType: 'market_order' | 'production_job' | 'shipment' | 'animal_feed';
  holderId: string;
}

export interface Reservation {
  holderType: string;
  holderId: string;
  lines: { reservationId: string; batchId: string; quantity: Qty }[];
  total: Qty;
}

export interface ConsumedLine {
  batchId: string;
  quantity: Qty;
  costBasis: bigint; // proportional cost removed from batch
  quality: number;
  expiresTick: bigint | null;
}

export interface InventoryApi {
  receive(tx: Tx, input: ReceiveInput): Promise<{ batchId: string; movementId: string }>;

  /** All-or-nothing. Throws AppError('insufficient_inventory', 409) with details {requested, available}. */
  reserve(tx: Tx, input: ReserveInput): Promise<Reservation>;

  /**
   * Consumes (part of) active reservations of a holder. If quantity omitted, consumes all remaining.
   * Decrements quantity & reserved, writes movement with given reason, returns consumed lines with cost.
   */
  consumeReserved(
    tx: Tx,
    holderType: string,
    holderId: string,
    reason: 'trade_out' | 'production_out' | 'feed' | 'shipment_out',
    opts?: { quantity?: Qty; sourceType?: string; sourceId?: string; gameTick?: bigint },
  ): Promise<ConsumedLine[]>;

  /** Releases remaining active reservations of a holder (cancel). */
  release(tx: Tx, holderType: string, holderId: string): Promise<void>;

  /** Direct consume without prior reservation (reserve+consume in one step). Used by simulation feeding. */
  consume(
    tx: Tx,
    input: Omit<ReserveInput, 'holderType' | 'holderId'> & {
      reason: 'feed' | 'spoilage' | 'production_out' | 'adjustment';
      sourceType?: string;
      sourceId?: string;
      gameTick?: bigint;
      allowPartial?: boolean; // if true consume min(available, quantity) instead of throwing
    },
  ): Promise<{ consumed: Qty; lines: ConsumedLine[] }>;

  available(tx: Tx, orgId: string, warehouseId: string, productId: string): Promise<Qty>;

  /** Expires batches with expiresTick <= tick (reason 'spoilage'). Idempotent per tick. */
  expire(tx: Tx, worldId: string, tick: bigint): Promise<number>;
}

export const INVENTORY_API = Symbol('INVENTORY_API');

export interface CatalogApi {
  productBySku(tx: Tx, sku: string): Promise<{ id: string; sku: string; unit: string; perishable: boolean; shelfLifeTicks: number | null }>;
}
export const CATALOG_API = Symbol('CATALOG_API');
