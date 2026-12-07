import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../../common/db/tx';
import { AppError, Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import { D, Decimal, proRata, qstr } from '../../common/money';
import { inventoryBatches, inventoryMovements, inventoryReservations, organizations, products } from '../../db/schema';
import type { ConsumedLine, InventoryApi, Qty, ReceiveInput, Reservation, ReserveInput } from './inventory.contract';

/** Locked batch row (raw SQL; numeric -> string, int8 -> string). */
type BatchRow = {
  id: string;
  org_id: string;
  warehouse_id: string;
  product_id: string;
  quantity: string;
  reserved: string;
  quality: number;
  cost_basis: string;
  produced_tick: string;
  expires_tick: string | null;
};

interface BatchState {
  id: string;
  orgId: string;
  quantity: Decimal;
  reserved: Decimal;
  costBasis: bigint;
  quality: number;
  producedTick: bigint;
  expiresTick: bigint | null;
}

const toState = (r: BatchRow): BatchState => ({
  id: r.id,
  orgId: r.org_id,
  quantity: D(r.quantity),
  reserved: D(r.reserved),
  costBasis: BigInt(r.cost_basis),
  quality: Number(r.quality),
  producedTick: BigInt(r.produced_tick),
  expiresTick: r.expires_tick == null ? null : BigInt(r.expires_tick),
});

const cmpBig = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** FEFO: expires_tick NULLS LAST, produced_tick, id. FIFO: produced_tick, id. */
function pickOrder(strategy: 'FEFO' | 'FIFO') {
  return (a: BatchState, b: BatchState): number => {
    if (strategy === 'FEFO') {
      if (a.expiresTick !== b.expiresTick) {
        if (a.expiresTick === null) return 1;
        if (b.expiresTick === null) return -1;
        const c = cmpBig(a.expiresTick, b.expiresTick);
        if (c) return c;
      }
    }
    const c = cmpBig(a.producedTick, b.producedTick);
    if (c) return c;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

/** Cost removed when taking `take` out of a batch: pro-rata, the last unit takes the remainder. */
function costFor(b: BatchState, take: Decimal): bigint {
  if (take.gte(b.quantity)) return b.costBasis;
  const c = proRata(b.costBasis, take, b.quantity);
  return c > b.costBasis ? b.costBasis : c;
}

const isUuid = (v?: string | null) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

@Injectable()
export class InventoryService implements InventoryApi {
  // ───────────────────────── receive ─────────────────────────

  async receive(tx: Tx, input: ReceiveInput): Promise<{ batchId: string; movementId: string }> {
    const qty = D(input.quantity);
    if (!qty.isFinite() || qty.lte(0) || qty.decimalPlaces() > 4) throw Errors.validation({ field: 'quantity', reason: 'must be > 0 (max 4 dp)' });
    if (input.costBasis < 0n) throw Errors.validation({ field: 'costBasis', reason: 'must be >= 0' });
    const quality = input.quality ?? 100;
    if (!Number.isInteger(quality) || quality < 0 || quality > 100) throw Errors.validation({ field: 'quality' });

    const [org] = await tx
      .select({ kind: organizations.kind, worldId: organizations.worldId })
      .from(organizations)
      .where(eq(organizations.id, input.orgId));
    if (!org) throw Errors.notFound('Tashkilot');
    if (input.reason === 'genesis' && org.kind !== 'system' && org.kind !== 'npc') {
      throw new AppError('forbidden', 403, 'Genesis faqat tizim/NPC tashkilotlari uchun', { reason: 'genesis_not_allowed' });
    }

    const [product] = await tx
      .select({ shelfLifeTicks: products.shelfLifeTicks })
      .from(products)
      .where(eq(products.id, input.productId));
    if (!product) throw Errors.notFound('Mahsulot');

    const expiresTick =
      input.expiresTick !== undefined
        ? input.expiresTick
        : product.shelfLifeTicks != null
          ? input.producedTick + BigInt(product.shelfLifeTicks)
          : null;

    // Merge only into an identical lot (same owner, place, product, quality, produced & expiry).
    const found = await tx.execute<{ id: string }>(sql`
      SELECT id FROM inventory_batches
      WHERE org_id = ${input.orgId} AND warehouse_id = ${input.warehouseId} AND product_id = ${input.productId}
        AND quality = ${quality} AND produced_tick = ${input.producedTick.toString()}
        AND expires_tick IS NOT DISTINCT FROM ${expiresTick === null ? null : expiresTick.toString()}::bigint
      ORDER BY id LIMIT 1 FOR UPDATE`);

    let batchId: string;
    if (found.rows[0]) {
      batchId = found.rows[0].id;
      await tx.execute(sql`
        UPDATE inventory_batches
        SET quantity = quantity + ${qstr(qty)}::numeric, cost_basis = cost_basis + ${input.costBasis.toString()}::bigint,
            version = version + 1, updated_at = now()
        WHERE id = ${batchId}`);
    } else {
      const [row] = await tx
        .insert(inventoryBatches)
        .values({
          orgId: input.orgId,
          warehouseId: input.warehouseId,
          productId: input.productId,
          quantity: qstr(qty),
          quality,
          costBasis: input.costBasis,
          producedTick: input.producedTick,
          expiresTick,
        })
        .returning({ id: inventoryBatches.id });
      batchId = row.id;
    }

    const movementId = await this.writeMovement(tx, batchId, qty, input.costBasis, input.reason, input);
    await emit(tx, {
      type: 'InventoryReceived',
      aggregate: 'inventory_batch',
      aggregateId: batchId,
      orgId: input.orgId,
      worldId: org.worldId,
      gameTick: input.gameTick ?? input.producedTick,
      payload: {
        batchId,
        movementId,
        warehouseId: input.warehouseId,
        productId: input.productId,
        quantity: qstr(qty),
        costBasis: input.costBasis,
        reason: input.reason,
      },
    });
    return { batchId, movementId };
  }

  // ───────────────────────── reserve ─────────────────────────

  async reserve(tx: Tx, input: ReserveInput): Promise<Reservation> {
    const qty = this.positive(input.quantity);
    const picks = await this.pick(tx, input, qty, false);

    const lines: Reservation['lines'] = [];
    for (const { batch, take } of picks) {
      const [r] = await tx
        .insert(inventoryReservations)
        .values({ batchId: batch.id, quantity: qstr(take), holderType: input.holderType, holderId: input.holderId })
        .returning({ id: inventoryReservations.id });
      await tx.execute(sql`
        UPDATE inventory_batches SET reserved = reserved + ${qstr(take)}::numeric, version = version + 1, updated_at = now()
        WHERE id = ${batch.id}`);
      lines.push({ reservationId: r.id, batchId: batch.id, quantity: take });
    }
    await emit(tx, {
      type: 'InventoryReserved',
      aggregate: 'inventory_reservation',
      aggregateId: input.holderId,
      orgId: input.orgId,
      payload: {
        holderType: input.holderType,
        holderId: input.holderId,
        productId: input.productId,
        warehouseId: input.warehouseId,
        quantity: qstr(qty),
        lines: lines.map((l) => ({ batchId: l.batchId, quantity: qstr(l.quantity) })),
      },
    });
    return { holderType: input.holderType, holderId: input.holderId, lines, total: qty };
  }

  // ───────────────────────── consumeReserved ─────────────────────────

  async consumeReserved(
    tx: Tx,
    holderType: string,
    holderId: string,
    reason: 'trade_out' | 'production_out' | 'feed' | 'shipment_out',
    opts: { quantity?: Qty; sourceType?: string; sourceId?: string; gameTick?: bigint } = {},
  ): Promise<ConsumedLine[]> {
    const res = await this.activeReservations(tx, holderType, holderId);
    const batches = await this.lockBatches(tx, [...new Set(res.map((r) => r.batchId))]);
    const remaining = res.reduce((a, r) => a.plus(r.quantity), D(0));
    let want = opts.quantity === undefined ? remaining : this.positive(opts.quantity);
    if (want.gt(remaining)) {
      throw Errors.insufficientInventory({ requested: want.toString(), available: remaining.toString(), holderType, holderId });
    }

    // Consume in FEFO order of the reserved batches.
    const order = pickOrder('FEFO');
    res.sort((a, b) => order(batches.get(a.batchId)!, batches.get(b.batchId)!) || (a.id < b.id ? -1 : 1));

    const lines: ConsumedLine[] = [];
    for (const r of res) {
      if (want.lte(0)) break;
      const take = Decimal.min(want, r.quantity);
      const b = batches.get(r.batchId)!;
      const cost = await this.takeFromBatch(tx, b, take, true, reason, opts);
      if (take.eq(r.quantity)) {
        await tx.execute(sql`UPDATE inventory_reservations SET status = 'consumed', updated_at = now() WHERE id = ${r.id}`);
      } else {
        await tx.execute(sql`
          UPDATE inventory_reservations SET quantity = quantity - ${qstr(take)}::numeric, updated_at = now() WHERE id = ${r.id}`);
      }
      lines.push({ batchId: b.id, quantity: take, costBasis: cost, quality: b.quality, expiresTick: b.expiresTick });
      want = want.minus(take);
    }

    if (lines.length) {
      const orgId = batches.get(lines[0].batchId)!.orgId;
      await emit(tx, {
        type: 'InventoryConsumed',
        aggregate: 'inventory_reservation',
        aggregateId: isUuid(holderId) ? holderId : lines[0].batchId,
        orgId,
        gameTick: opts.gameTick ?? null,
        payload: { holderType, holderId, reason, lines: lines.map((l) => ({ ...l, quantity: qstr(l.quantity) })) },
      });
    }
    return lines;
  }

  // ───────────────────────── release ─────────────────────────

  async release(tx: Tx, holderType: string, holderId: string): Promise<void> {
    const res = await this.activeReservations(tx, holderType, holderId);
    if (!res.length) return;
    await this.lockBatches(tx, [...new Set(res.map((r) => r.batchId))]);
    for (const r of res) {
      await tx.execute(sql`
        UPDATE inventory_batches SET reserved = reserved - ${qstr(r.quantity)}::numeric, version = version + 1, updated_at = now()
        WHERE id = ${r.batchId}`);
    }
    await tx
      .update(inventoryReservations)
      .set({ status: 'released' })
      .where(inArray(inventoryReservations.id, res.map((r) => r.id)));
  }

  // ───────────────────────── consume (direct) ─────────────────────────

  async consume(
    tx: Tx,
    input: Omit<ReserveInput, 'holderType' | 'holderId'> & {
      reason: 'feed' | 'spoilage' | 'production_out' | 'adjustment';
      sourceType?: string;
      sourceId?: string;
      gameTick?: bigint;
      allowPartial?: boolean;
    },
  ): Promise<{ consumed: Qty; lines: ConsumedLine[] }> {
    const qty = this.positive(input.quantity);
    const picks = await this.pick(tx, input, qty, !!input.allowPartial);
    const lines: ConsumedLine[] = [];
    let consumed = D(0);
    for (const { batch, take } of picks) {
      const cost = await this.takeFromBatch(tx, batch, take, false, input.reason, input);
      lines.push({ batchId: batch.id, quantity: take, costBasis: cost, quality: batch.quality, expiresTick: batch.expiresTick });
      consumed = consumed.plus(take);
    }
    if (lines.length) {
      await emit(tx, {
        type: 'InventoryConsumed',
        aggregate: 'inventory_batch',
        aggregateId: lines[0].batchId,
        orgId: input.orgId,
        gameTick: input.gameTick ?? null,
        payload: {
          reason: input.reason,
          productId: input.productId,
          warehouseId: input.warehouseId,
          lines: lines.map((l) => ({ ...l, quantity: qstr(l.quantity) })),
        },
      });
    }
    return { consumed, lines };
  }

  // ───────────────────────── available ─────────────────────────

  async available(tx: Tx, orgId: string, warehouseId: string, productId: string): Promise<Qty> {
    const r = await tx.execute<{ s: string | null }>(sql`
      SELECT COALESCE(SUM(b.quantity - b.reserved), 0)::text AS s FROM inventory_batches b
      WHERE b.org_id = ${orgId} AND b.warehouse_id = ${warehouseId} AND b.product_id = ${productId}
        AND b.quantity > b.reserved AND ${this.notExpired(orgId)}`);
    return D(r.rows[0]?.s ?? '0');
  }

  // ───────────────────────── expire ─────────────────────────

  async expire(tx: Tx, worldId: string, tick: bigint): Promise<number> {
    const r = await tx.execute<BatchRow>(sql`
      SELECT b.id, b.org_id, b.warehouse_id, b.product_id, b.quantity, b.reserved, b.quality, b.cost_basis,
             b.produced_tick, b.expires_tick
      FROM inventory_batches b JOIN organizations o ON o.id = b.org_id
      WHERE o.world_id = ${worldId} AND b.expires_tick IS NOT NULL AND b.expires_tick <= ${tick.toString()}::bigint
        AND b.quantity > b.reserved
      ORDER BY b.id
      FOR UPDATE OF b`);
    let n = 0;
    for (const row of r.rows) {
      const b = toState(row);
      const spoil = b.quantity.minus(b.reserved);
      if (spoil.lte(0)) continue;
      const cost = await this.takeFromBatch(tx, b, spoil, false, 'spoilage', { gameTick: tick, sourceType: 'expiry' });
      await emit(tx, {
        type: 'InventoryConsumed',
        aggregate: 'inventory_batch',
        aggregateId: b.id,
        orgId: b.orgId,
        worldId,
        gameTick: tick,
        payload: { reason: 'spoilage', batchId: b.id, quantity: qstr(spoil), costBasis: cost },
      });
      n++;
    }
    return n;
  }

  // ───────────────────────── internals ─────────────────────────

  private positive(v: Qty): Decimal {
    const q = D(v);
    if (!q.isFinite() || q.lte(0) || q.decimalPlaces() > 4) throw Errors.validation({ field: 'quantity', reason: 'must be > 0 (max 4 dp)' });
    return q;
  }

  /** Batches past their expiry (relative to the owner's world clock) are not usable. */
  private notExpired(orgId: string) {
    return sql`(b.expires_tick IS NULL OR b.expires_tick > COALESCE(
      (SELECT gc.current_tick FROM game_clock gc JOIN organizations o ON o.world_id = gc.world_id WHERE o.id = ${orgId}), -1))`;
  }

  /**
   * Locks candidate batches (ids ascending), then allocates in FEFO/FIFO order.
   * All-or-nothing unless allowPartial.
   */
  private async pick(
    tx: Tx,
    input: Pick<ReserveInput, 'orgId' | 'warehouseId' | 'productId' | 'minQuality' | 'strategy'>,
    qty: Decimal,
    allowPartial: boolean,
  ): Promise<{ batch: BatchState; take: Decimal }[]> {
    const minQuality = input.minQuality ?? 0;
    const r = await tx.execute<BatchRow>(sql`
      SELECT b.id, b.org_id, b.warehouse_id, b.product_id, b.quantity, b.reserved, b.quality, b.cost_basis,
             b.produced_tick, b.expires_tick
      FROM inventory_batches b
      WHERE b.org_id = ${input.orgId} AND b.warehouse_id = ${input.warehouseId} AND b.product_id = ${input.productId}
        AND b.quantity > b.reserved AND b.quality >= ${minQuality} AND ${this.notExpired(input.orgId)}
      ORDER BY b.id
      FOR UPDATE OF b`);
    const batches = r.rows.map(toState).sort(pickOrder(input.strategy ?? 'FEFO'));
    const available = batches.reduce((a, b) => a.plus(b.quantity.minus(b.reserved)), D(0));
    if (available.lt(qty) && !allowPartial) {
      throw Errors.insufficientInventory({ requested: qty.toString(), available: available.toString() });
    }
    const out: { batch: BatchState; take: Decimal }[] = [];
    let want = qty;
    for (const b of batches) {
      if (want.lte(0)) break;
      const free = b.quantity.minus(b.reserved);
      if (free.lte(0)) continue;
      const take = Decimal.min(free, want);
      out.push({ batch: b, take });
      want = want.minus(take);
    }
    return out;
  }

  private async lockBatches(tx: Tx, ids: string[]): Promise<Map<string, BatchState>> {
    const map = new Map<string, BatchState>();
    if (!ids.length) return map;
    const sorted = [...ids].sort();
    const r = await tx.execute<BatchRow>(sql`
      SELECT id, org_id, warehouse_id, product_id, quantity, reserved, quality, cost_basis, produced_tick, expires_tick
      FROM inventory_batches WHERE id IN (${sql.join(sorted.map((i) => sql`${i}::uuid`), sql`, `)})
      ORDER BY id FOR UPDATE`);
    for (const row of r.rows) map.set(row.id, toState(row));
    return map;
  }

  private async activeReservations(tx: Tx, holderType: string, holderId: string) {
    // Batches are locked by callers after this read; reservation rows are only mutated while their batch is locked.
    const rows = await tx
      .select({ id: inventoryReservations.id, batchId: inventoryReservations.batchId, quantity: inventoryReservations.quantity })
      .from(inventoryReservations)
      .where(
        and(
          eq(inventoryReservations.holderType, holderType),
          eq(inventoryReservations.holderId, holderId),
          eq(inventoryReservations.status, 'active'),
        ),
      );
    if (!rows.length) return [];
    // Lock order: batches (ids ascending) first, then re-read + lock the reservation rows.
    await this.lockBatches(tx, [...new Set(rows.map((r) => r.batchId))]);
    const fresh = await tx
      .select({ id: inventoryReservations.id, batchId: inventoryReservations.batchId, quantity: inventoryReservations.quantity })
      .from(inventoryReservations)
      .where(
        and(
          eq(inventoryReservations.holderType, holderType),
          eq(inventoryReservations.holderId, holderId),
          eq(inventoryReservations.status, 'active'),
        ),
      )
      .for('update');
    return fresh.map((r) => ({ id: r.id, batchId: r.batchId, quantity: D(r.quantity) }));
  }

  /** Decrements a (locked) batch, updates in-memory state, writes a negative movement. Returns cost removed. */
  private async takeFromBatch(
    tx: Tx,
    b: BatchState,
    take: Decimal,
    fromReserved: boolean,
    reason: string,
    opts: { sourceType?: string; sourceId?: string; gameTick?: bigint },
  ): Promise<bigint> {
    const cost = costFor(b, take);
    await tx.execute(sql`
      UPDATE inventory_batches
      SET quantity = quantity - ${qstr(take)}::numeric,
          reserved = reserved - ${fromReserved ? qstr(take) : '0'}::numeric,
          cost_basis = cost_basis - ${cost.toString()}::bigint,
          version = version + 1, updated_at = now()
      WHERE id = ${b.id}`);
    b.quantity = b.quantity.minus(take);
    if (fromReserved) b.reserved = b.reserved.minus(take);
    b.costBasis -= cost;
    await this.writeMovement(tx, b.id, take.neg(), -cost, reason, opts);
    return cost;
  }

  private async writeMovement(
    tx: Tx,
    batchId: string,
    delta: Decimal,
    costDelta: bigint,
    reason: string,
    opts: { sourceType?: string; sourceId?: string; gameTick?: bigint },
  ): Promise<string> {
    const [m] = await tx
      .insert(inventoryMovements)
      .values({
        batchId,
        delta: qstr(delta),
        costDelta,
        reason,
        sourceType: opts.sourceType ?? null,
        sourceId: isUuid(opts.sourceId) ? opts.sourceId! : null,
        gameTick: opts.gameTick ?? null,
      })
      .returning({ id: inventoryMovements.id });
    return m.id;
  }
}
