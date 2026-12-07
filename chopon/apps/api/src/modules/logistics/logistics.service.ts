/**
 * Logistics: shipments created by market trades and their delivery + trade settlement.
 *
 * Money model (ledger is raw-sum, org accounts never negative, no zero postings):
 *  - shipping cost: buyer cash → npc_logistics cash at trade time (txType 'logistics').
 *    NPC buyers (org kind 'npc') are funded from system:npc_budget instead of their own cash (NPC↔NPC flow only).
 *  - settlement on delivery: buyer escrow → seller cash (amount − fee) + system:fees (fee).
 *  - perishables that expired during transit (expiresTick <= delivery tick) are NOT delivered; the buyer gets the
 *    pro-rata part of the trade amount back from escrow to cash, the seller is paid (and the fee charged) only for
 *    the delivered part. market_trades.fee is updated to the fee actually charged.
 */
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import { D, Decimal, proRata, qstr, vsom } from '../../common/money';
import type { TickContext } from '../../common/sim/tick-stage';
import {
  marketTrades, organizations, shipmentEvents, shipmentItems, shipments,
} from '../../db/schema';
import { CONFIG_API, ConfigApi, EconomyConfig } from '../config/economy-config';
import { ConsumedLine, INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { LEDGER_API, LedgerApi, PostingInput } from '../ledger/ledger.contract';

export interface CreateTradeShipmentInput {
  worldId: string;
  tradeId: string;
  productId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  buyerOrgId: string;
  sellerOrgId: string;
  lines: ConsumedLine[];
  tick: bigint;
  cfg: EconomyConfig;
}

/** Pure: shipping cost (tiyin) and ETA (ticks) from config. */
export function shippingQuote(cfg: EconomyConfig, distanceKm?: string): { distanceKm: Decimal; cost: bigint; etaTicks: bigint } {
  const km = D(distanceKm ?? cfg.logistics.defaultDistanceKm);
  const cost = BigInt(D(vsom(cfg.logistics.vsomPerKm).toString()).mul(km).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
  const etaTicks = BigInt(km.mul(D(cfg.logistics.ticksPerKm)).toDecimalPlaces(0, Decimal.ROUND_CEIL).toFixed(0));
  return { distanceKm: km, cost, etaTicks };
}

const nonZero = (ps: PostingInput[]) => ps.filter((p) => p.amount !== 0n);

@Injectable()
export class LogisticsService {
  constructor(
    private readonly dbService: DbService,
    @Inject(LEDGER_API) private readonly ledger: LedgerApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CONFIG_API) private readonly config: ConfigApi,
  ) {}

  async orgByCode(tx: Tx, worldId: string, code: string): Promise<{ id: string; kind: string }> {
    const [o] = await tx
      .select({ id: organizations.id, kind: organizations.kind })
      .from(organizations)
      .where(and(eq(organizations.worldId, worldId), eq(organizations.code, code)));
    if (!o) throw Errors.notFound(`Tashkilot (${code})`);
    return o;
  }

  async orgKind(tx: Tx, orgId: string): Promise<string> {
    const [o] = await tx.select({ kind: organizations.kind }).from(organizations).where(eq(organizations.id, orgId));
    return o?.kind ?? 'player';
  }

  /**
   * Creates a pending shipment for a trade and charges the buyer the shipping cost immediately.
   * Throws insufficient_funds (409) if a player buyer cannot pay — the caller's transaction must roll back.
   */
  async createForTrade(tx: Tx, i: CreateTradeShipmentInput): Promise<{ shipmentId: string; cost: bigint; etaTick: bigint }> {
    const carrier = await this.orgByCode(tx, i.worldId, 'npc_logistics');
    const q = shippingQuote(i.cfg);
    const shipmentId = randomUUID();
    const etaTick = i.tick + q.etaTicks;

    await tx.insert(shipments).values({
      id: shipmentId,
      worldId: i.worldId,
      carrierOrgId: carrier.id,
      fromWarehouseId: i.fromWarehouseId,
      toWarehouseId: i.toWarehouseId,
      distanceKm: q.distanceKm.toFixed(2),
      cost: q.cost,
      payerOrgId: i.buyerOrgId,
      tradeId: i.tradeId,
      status: 'pending',
      departTick: i.tick,
      etaTick,
    });
    if (i.lines.length) {
      await tx.insert(shipmentItems).values(
        i.lines.map((l) => ({
          shipmentId,
          productId: i.productId,
          quantity: qstr(l.quantity),
          costBasis: l.costBasis,
          quality: l.quality,
          expiresTick: l.expiresTick,
          ownerOrgId: i.buyerOrgId,
        })),
      );
    }
    await tx.insert(shipmentEvents).values({ shipmentId, status: 'pending', gameTick: i.tick, note: `trade ${i.tradeId}` });

    if (q.cost > 0n && carrier.id !== i.buyerOrgId) {
      const buyerKind = await this.orgKind(tx, i.buyerOrgId);
      const source = buyerKind === 'npc' || buyerKind === 'system'
        ? { system: 'npc_budget' }
        : { orgId: i.buyerOrgId, code: 'cash' };
      await this.ledger.post(tx, {
        worldId: i.worldId,
        txType: 'logistics',
        idempotencyKey: `ship:${shipmentId}:freight`,
        referenceType: 'shipment',
        referenceId: shipmentId,
        gameTick: i.tick,
        memo: `freight for trade ${i.tradeId}`,
        postings: [
          { account: source, amount: -q.cost },
          { account: { orgId: carrier.id, code: 'cash' }, amount: q.cost },
        ],
      });
    }

    await emit(tx, {
      type: 'ShipmentCreated',
      aggregate: 'shipment',
      aggregateId: shipmentId,
      orgId: i.buyerOrgId,
      worldId: i.worldId,
      gameTick: i.tick,
      payload: {
        shipmentId, tradeId: i.tradeId, from: i.fromWarehouseId, to: i.toWarehouseId, etaTick, cost: q.cost,
        carrierOrgId: carrier.id, payerOrgId: i.buyerOrgId, sellerOrgId: i.sellerOrgId,
      },
    });
    return { shipmentId, cost: q.cost, etaTick };
  }

  /** Tick stage body: departs pending shipments and delivers due ones. Safe to re-run for the same tick. */
  async processTick(ctx: Pick<TickContext, 'worldId' | 'tick'>): Promise<{ delivered: number; departed: number }> {
    const due = await this.dbService.db
      .select({ id: shipments.id })
      .from(shipments)
      .where(
        and(
          eq(shipments.worldId, ctx.worldId),
          inArray(shipments.status, ['pending', 'in_transit']),
          or(lte(shipments.etaTick, ctx.tick), and(eq(shipments.status, 'pending'), lte(shipments.departTick, ctx.tick))),
        ),
      )
      .orderBy(shipments.id);
    let delivered = 0;
    let departed = 0;
    for (const { id } of due) {
      const r = await this.dbService.tx((tx) => this.advance(tx, id, ctx.tick));
      if (r === 'delivered') delivered++;
      if (r === 'departed') departed++;
    }
    return { delivered, departed };
  }

  /** Moves one shipment forward. Locks the shipment row; idempotent by status + ledger keys. */
  async advance(tx: Tx, shipmentId: string, tick: bigint): Promise<'delivered' | 'departed' | 'noop'> {
    const [s] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId)).for('update');
    if (!s || (s.status !== 'pending' && s.status !== 'in_transit')) return 'noop';

    let status = s.status;
    if (status === 'pending' && (s.departTick ?? tick) <= tick) {
      await tx.update(shipments).set({ status: 'in_transit', departTick: s.departTick ?? tick, version: sql`${shipments.version} + 1` })
        .where(eq(shipments.id, s.id));
      await tx.insert(shipmentEvents).values({ shipmentId: s.id, status: 'in_transit', gameTick: tick });
      status = 'in_transit';
    }
    if (s.etaTick === null || s.etaTick > tick) return status !== s.status ? 'departed' : 'noop';

    // ── deliver ──
    const items = await tx.select().from(shipmentItems).where(eq(shipmentItems.shipmentId, s.id)).orderBy(shipmentItems.id);
    let deliveredQty = D(0);
    let spoiledQty = D(0);
    const delivered: { productId: string; quantity: string; ownerOrgId: string; batchId: string }[] = [];
    for (const it of items) {
      const q = D(it.quantity);
      if (it.expiresTick !== null && it.expiresTick <= tick) {
        spoiledQty = spoiledQty.plus(q);
        continue;
      }
      const r = await this.inventory.receive(tx, {
        orgId: it.ownerOrgId,
        warehouseId: s.toWarehouseId,
        productId: it.productId,
        quantity: q,
        costBasis: it.costBasis,
        quality: it.quality,
        producedTick: s.departTick ?? tick,
        expiresTick: it.expiresTick,
        reason: 'shipment_in',
        sourceType: 'shipment',
        sourceId: s.id,
        gameTick: tick,
      });
      deliveredQty = deliveredQty.plus(q);
      delivered.push({ productId: it.productId, quantity: qstr(q), ownerOrgId: it.ownerOrgId, batchId: r.batchId });
    }

    await tx.update(shipments)
      .set({ status: 'delivered', deliveredTick: tick, version: sql`${shipments.version} + 1` })
      .where(eq(shipments.id, s.id));
    await tx.insert(shipmentEvents).values({
      shipmentId: s.id,
      status: 'delivered',
      gameTick: tick,
      note: spoiledQty.gt(0) ? `spoiled ${qstr(spoiledQty)}` : null,
    });

    if (s.tradeId) await this.settleTrade(tx, s.tradeId, s.id, deliveredQty, tick);

    await emit(tx, {
      type: 'ShipmentDelivered',
      aggregate: 'shipment',
      aggregateId: s.id,
      orgId: s.payerOrgId,
      worldId: s.worldId,
      gameTick: tick,
      payload: { shipmentId: s.id, tradeId: s.tradeId, items: delivered, deliveredTick: tick, spoiledQty: qstr(spoiledQty) },
    });
    return 'delivered';
  }

  private async settleTrade(tx: Tx, tradeId: string, shipmentId: string, deliveredQty: Decimal, tick: bigint) {
    const [t] = await tx.select().from(marketTrades).where(eq(marketTrades.id, tradeId)).for('update');
    if (!t || t.status !== 'awaiting_delivery') return;
    const tradeQty = D(t.quantity);
    const full = deliveredQty.gte(tradeQty);
    const deliveredAmount = full ? t.amount : proRata(t.amount, deliveredQty, tradeQty);
    const fee = full ? t.fee : proRata(t.fee, deliveredQty, tradeQty);
    const refund = t.amount - deliveredAmount;
    const postings = nonZero([
      { account: { orgId: t.buyerOrgId, code: 'escrow' }, amount: -t.amount },
      { account: { orgId: t.sellerOrgId, code: 'cash' }, amount: deliveredAmount - fee },
      { account: { system: 'fees' }, amount: fee },
      { account: { orgId: t.buyerOrgId, code: 'cash' }, amount: refund },
    ]);
    if (postings.length >= 2) {
      await this.ledger.post(tx, {
        worldId: t.worldId,
        txType: 'trade_settlement',
        idempotencyKey: `ship:${shipmentId}:settle`,
        referenceType: 'market_trade',
        referenceId: t.id,
        gameTick: tick,
        memo: refund > 0n ? `spoiled in transit, refund ${refund}` : undefined,
        postings,
      });
    }
    await tx.update(marketTrades).set({ status: 'settled', fee }).where(eq(marketTrades.id, t.id));
  }

  // ───────────── reads ─────────────

  /** Shipments visible to org: carrier, payer/buyer, item owner or trade seller. */
  private visibleTo(orgId: string) {
    return sql`(${shipments.carrierOrgId} = ${orgId} OR ${shipments.payerOrgId} = ${orgId}
      OR EXISTS (SELECT 1 FROM shipment_items si WHERE si.shipment_id = ${shipments.id} AND si.owner_org_id = ${orgId})
      OR EXISTS (SELECT 1 FROM market_trades mt WHERE mt.id = ${shipments.tradeId} AND (mt.seller_org_id = ${orgId} OR mt.buyer_org_id = ${orgId})))`;
  }

  async listForOrg(orgId: string, worldId: string, limit = 50) {
    const rows = await this.dbService.db
      .select()
      .from(shipments)
      .where(and(eq(shipments.worldId, worldId), this.visibleTo(orgId)))
      .orderBy(sql`${shipments.createdAt} DESC`)
      .limit(Math.min(Math.max(limit, 1), 200));
    return rows;
  }

  async getForOrg(orgId: string, worldId: string, id: string) {
    const [s] = await this.dbService.db
      .select()
      .from(shipments)
      .where(and(eq(shipments.id, id), eq(shipments.worldId, worldId), this.visibleTo(orgId)));
    if (!s) throw Errors.notFound('Yuk');
    const items = await this.dbService.db.select().from(shipmentItems).where(eq(shipmentItems.shipmentId, id));
    const events = await this.dbService.db.select().from(shipmentEvents).where(eq(shipmentEvents.shipmentId, id))
      .orderBy(shipmentEvents.createdAt);
    return { ...s, items, events };
  }
}
