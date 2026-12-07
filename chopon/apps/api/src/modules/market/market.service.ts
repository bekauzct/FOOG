/**
 * Market: order placement, matching, cancellation and read models.
 *
 * Rules (see docs/ECONOMY.md §7, ARCHITECTURE.md §4.3):
 *  - Every book (worldId, productId) is serialized with pg_advisory_xact_lock(hashtext(worldId || productId)).
 *  - Price-time priority; trade price = resting order's price; self-trade (same org) is skipped.
 *  - Limit price must be inside ±priceBandBp of the reference (24h real-time VWAP of trades, else config base price).
 *  - Buy: escrow = limit × qty (market: band high × qty) moved cash → escrow. Sell: inventory reservation (FEFO).
 *  - Market orders are immediate-or-cancel: the unfilled remainder is cancelled (escrow refunded / reservation released).
 *  - Quality: a sell order reserves only batches with quality >= its minQuality; a buy matches a sell only if
 *    sell.minQuality >= buy.minQuality.
 *  - Destination warehouse for buys: owned by the org, or a warehouse where the org already stores batches (custody,
 *    e.g. investor eggs/feed in npc_farm's warehouses).
 *  - Each trade: market_trades row (fee = feeBp of amount, awaiting_delivery), seller reservation consumed
 *    ('trade_out'), shipment created (buyer pays freight now), buyer escrow price-improvement refunded.
 *    Settlement (escrow → seller) happens on delivery in LogisticsService.
 *  - A resting player buy order whose owner cannot pay freight is skipped (does not block the book).
 *  - NPC grocery buy orders cap each seller at maxSharePerSellerBp of the order quantity per game day.
 */
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { AppError, Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import { D, Decimal, mulPrice, qstr, vsom } from '../../common/money';
import {
  gameClock, inventoryBatches, marketOrders, marketPrices, marketTrades, organizations, products, warehouses,
} from '../../db/schema';
import { CONFIG_API, ConfigApi, EconomyConfig } from '../config/economy-config';
import { INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';
import { LogisticsService, shippingQuote } from '../logistics/logistics.service';
import {
  escrowAfterFill, escrowUnitPrice, fillEconomics, inBand, orderStatusAfter, PriceBand, priceBand, qualityOk, Side, vwap,
} from './market.math';
import { sellerCap } from './npc-pricing';

export interface PlaceOrderInput {
  worldId: string;
  orgId: string;
  productId: string;
  side: Side;
  type: 'limit' | 'market';
  quantity: Decimal;
  limitPrice: bigint | null;
  warehouseId: string;
  minQuality: number;
  /** internal callers (NPC) may skip the destination custody check */
  internal?: boolean;
}

export type OrderRow = typeof marketOrders.$inferSelect;
export type TradeRow = typeof marketTrades.$inferSelect;

export interface PlaceOrderResult {
  order: OrderRow;
  trades: TradeRow[];
}

const OPEN = ['open', 'partially_filled'];
/** NPC orgs whose warehouses store player-owned stock in custody (investors without own buildings). */
export const CUSTODY_HOSTS = ['npc_farm'];

@Injectable()
export class MarketService {
  constructor(
    private readonly dbService: DbService,
    @Inject(LEDGER_API) private readonly ledger: LedgerApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CONFIG_API) private readonly config: ConfigApi,
    private readonly logistics: LogisticsService,
  ) {}

  // ───────────── helpers ─────────────

  async currentTick(tx: Tx, worldId: string): Promise<{ tick: bigint; ticksPerGameDay: number }> {
    const [c] = await tx.select().from(gameClock).where(eq(gameClock.worldId, worldId));
    return { tick: c?.currentTick ?? 0n, ticksPerGameDay: c?.ticksPerGameDay ?? 24 };
  }

  async productBySku(tx: Tx, sku: string) {
    const [p] = await tx.select().from(products).where(eq(products.sku, sku));
    if (!p) throw Errors.notFound('Mahsulot');
    return p;
  }

  async productIdBySku(sku: string): Promise<string> {
    return (await this.productBySku(this.dbService.db as unknown as Tx, sku)).id;
  }

  async productById(tx: Tx, id: string) {
    const [p] = await tx.select().from(products).where(eq(products.id, id));
    if (!p) throw Errors.notFound('Mahsulot');
    return p;
  }

  /** Reference price: VWAP of the last 24h (real time) of trades, else config npcBasePriceVsom. */
  async referencePrice(tx: Tx, worldId: string, productId: string, sku: string, cfg: EconomyConfig): Promise<bigint> {
    const rows = await tx
      .select({ amount: marketTrades.amount, quantity: marketTrades.quantity })
      .from(marketTrades)
      .where(and(eq(marketTrades.worldId, worldId), eq(marketTrades.productId, productId),
        sql`${marketTrades.createdAt} > now() - interval '24 hours'`));
    const v = vwap(rows.map((r) => ({ amount: r.amount, quantity: D(r.quantity) })));
    if (v !== null) return v;
    const base = cfg.products[sku]?.npcBasePriceVsom;
    if (base === undefined) throw new AppError('product_not_tradable', 422, 'Bu mahsulot bozorda sotilmaydi', { sku });
    return vsom(base);
  }

  async band(tx: Tx, worldId: string, productId: string, sku: string, cfg: EconomyConfig): Promise<PriceBand> {
    return priceBand(await this.referencePrice(tx, worldId, productId, sku, cfg), cfg.market.priceBandBp);
  }

  private async lockBook(tx: Tx, worldId: string, productId: string) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${worldId + productId}))`);
  }

  private async assertWarehouse(tx: Tx, i: PlaceOrderInput) {
    const [w] = await tx.select().from(warehouses).where(eq(warehouses.id, i.warehouseId));
    if (!w) throw Errors.notFound('Ombor');
    const [owner] = await tx.select({ worldId: organizations.worldId, code: organizations.code }).from(organizations)
      .where(eq(organizations.id, w.orgId));
    if (!owner || owner.worldId !== i.worldId) throw Errors.notFound('Ombor');
    if (w.orgId === i.orgId || i.internal) return;
    if (i.side === 'buy' && owner.code && CUSTODY_HOSTS.includes(owner.code)) return; // custody farm warehouses
    // custody: the org already stores batches in this warehouse (e.g. investor stock at npc_farm)
    const [b] = await tx
      .select({ id: inventoryBatches.id })
      .from(inventoryBatches)
      .where(and(eq(inventoryBatches.orgId, i.orgId), eq(inventoryBatches.warehouseId, i.warehouseId)))
      .limit(1);
    if (!b) throw new AppError('warehouse_not_allowed', 403, 'Bu ombordan foydalanish huquqi yo‘q', { warehouseId: i.warehouseId });
  }

  private async orgMeta(tx: Tx, orgId: string): Promise<{ kind: string; code: string | null }> {
    const [o] = await tx.select({ kind: organizations.kind, code: organizations.code }).from(organizations).where(eq(organizations.id, orgId));
    return o ?? { kind: 'player', code: null };
  }

  // ───────────── place order ─────────────

  async placeOrder(i: PlaceOrderInput): Promise<PlaceOrderResult> {
    return this.dbService.tx((tx) => this.placeOrderTx(tx, i));
  }

  async placeOrderTx(tx: Tx, i: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (!i.quantity.isFinite() || i.quantity.lte(0) || i.quantity.decimalPlaces() > 4) {
      throw Errors.validation({ field: 'quantity' });
    }
    if (i.type === 'limit' && (i.limitPrice === null || i.limitPrice <= 0n)) throw Errors.validation({ field: 'limitPrice' });
    if (i.type === 'market' && i.limitPrice !== null) throw Errors.validation({ field: 'limitPrice', reason: 'market_order_has_no_price' });
    if (!Number.isInteger(i.minQuality) || i.minQuality < 0 || i.minQuality > 100) throw Errors.validation({ field: 'minQuality' });

    const cfg = await this.config.get(i.worldId);
    const product = await this.productById(tx, i.productId);
    const { tick, ticksPerGameDay } = await this.currentTick(tx, i.worldId);

    await this.lockBook(tx, i.worldId, i.productId);
    await this.assertWarehouse(tx, i);

    const band = await this.band(tx, i.worldId, i.productId, product.sku, cfg);
    if (i.type === 'limit' && !inBand(i.limitPrice!, band)) {
      throw new AppError('price_out_of_band', 422, 'Narx ruxsat etilgan oraliqdan tashqarida', {
        reference: band.reference.toString(), low: band.low.toString(), high: band.high.toString(),
      });
    }
    // effective limit for matching (market orders are bounded by the band)
    const limit = i.type === 'limit' ? i.limitPrice! : i.side === 'buy' ? band.high : band.low;
    const unitEscrow = i.side === 'buy' ? escrowUnitPrice(i.type, i.limitPrice, band) : 0n;

    const orderId = randomUUID();
    const escrow = i.side === 'buy' ? mulPrice(unitEscrow, i.quantity) : 0n;
    const [order] = await tx
      .insert(marketOrders)
      .values({
        id: orderId,
        worldId: i.worldId,
        orgId: i.orgId,
        productId: i.productId,
        side: i.side,
        type: i.type,
        limitPrice: i.type === 'limit' ? i.limitPrice : null,
        quantity: qstr(i.quantity),
        minQuality: i.minQuality,
        warehouseId: i.warehouseId,
        escrowHeld: escrow,
        status: 'open',
      })
      .returning();

    if (i.side === 'buy') {
      if (escrow > 0n) {
        await this.ledger.post(tx, {
          worldId: i.worldId,
          txType: 'market_escrow',
          idempotencyKey: `order:${orderId}:escrow`,
          referenceType: 'market_order',
          referenceId: orderId,
          gameTick: tick,
          postings: [
            { account: { orgId: i.orgId, code: 'cash' }, amount: -escrow },
            { account: { orgId: i.orgId, code: 'escrow' }, amount: escrow },
          ],
        });
      }
    } else {
      await this.inventory.reserve(tx, {
        orgId: i.orgId,
        warehouseId: i.warehouseId,
        productId: i.productId,
        quantity: i.quantity,
        minQuality: i.minQuality,
        strategy: 'FEFO',
        holderType: 'market_order',
        holderId: orderId,
      });
    }

    await emit(tx, {
      type: 'MarketOrderCreated',
      aggregate: 'market_order',
      aggregateId: orderId,
      orgId: i.orgId,
      worldId: i.worldId,
      gameTick: tick,
      payload: { orderId, side: i.side, type: i.type, productId: i.productId, qty: qstr(i.quantity), limitPrice: order.limitPrice },
    });

    const trades = await this.match(tx, order, limit, unitEscrow, cfg, tick, ticksPerGameDay);

    // reload incoming order state
    let [fresh] = await tx.select().from(marketOrders).where(eq(marketOrders.id, orderId));
    if (fresh.type === 'market' && OPEN.includes(fresh.status)) {
      fresh = await this.cancelLocked(tx, fresh, tick, 'ioc');
    }
    return { order: fresh, trades };
  }

  /**
   * Matches `incoming` (already persisted, escrow/reservation in place) against the resting book.
   * Caller holds the book advisory lock.
   */
  private async match(
    tx: Tx, incoming: OrderRow, limit: bigint, incomingUnitEscrow: bigint, cfg: EconomyConfig, tick: bigint, ticksPerGameDay: number,
  ): Promise<TradeRow[]> {
    const opp: Side = incoming.side === 'buy' ? 'sell' : 'buy';
    const priceCond = incoming.side === 'buy'
      ? sql`${marketOrders.limitPrice} <= ${limit}`
      : sql`${marketOrders.limitPrice} >= ${limit}`;
    const qualityCond = incoming.side === 'buy'
      ? sql`${marketOrders.minQuality} >= ${incoming.minQuality}`
      : sql`${marketOrders.minQuality} <= ${incoming.minQuality}`;
    const resting = await tx
      .select()
      .from(marketOrders)
      .where(and(
        eq(marketOrders.worldId, incoming.worldId),
        eq(marketOrders.productId, incoming.productId),
        eq(marketOrders.side, opp),
        inArray(marketOrders.status, OPEN),
        ne(marketOrders.orgId, incoming.orgId), // self-trade prevention
        sql`${marketOrders.limitPrice} IS NOT NULL`,
        priceCond,
        qualityCond,
      ))
      .orderBy(
        incoming.side === 'buy' ? asc(marketOrders.limitPrice) : desc(marketOrders.limitPrice),
        asc(marketOrders.createdAt),
        asc(marketOrders.id),
      )
      .for('update');

    const trades: TradeRow[] = [];
    let inc = { filled: D(incoming.filled), escrowHeld: incoming.escrowHeld };
    const incQty = D(incoming.quantity);
    const metaCache = new Map<string, { kind: string; code: string | null }>();
    const meta = async (orgId: string) => {
      if (!metaCache.has(orgId)) metaCache.set(orgId, await this.orgMeta(tx, orgId));
      return metaCache.get(orgId)!;
    };
    const freight = this.freightCost(cfg);
    const dayStart = (tick / BigInt(ticksPerGameDay)) * BigInt(ticksPerGameDay);

    for (const r of resting) {
      const remaining = incQty.minus(inc.filled);
      if (remaining.lte(0)) break;
      if (!qualityOk(incoming.side as Side, incoming.minQuality, r.minQuality)) continue;
      const rRemaining = D(r.quantity).minus(D(r.filled));
      if (rRemaining.lte(0)) continue;
      let q = Decimal.min(remaining, rRemaining);

      const buy = incoming.side === 'buy' ? null : r; // resting buy (null → incoming is the buyer)
      const buyerOrgId = incoming.side === 'buy' ? incoming.orgId : r.orgId;
      const sellerOrgId = incoming.side === 'sell' ? incoming.orgId : r.orgId;
      const buyOrderRow = incoming.side === 'buy' ? incoming : r;

      // NPC grocery per-seller daily cap
      const buyerMeta = await meta(buyerOrgId);
      if (buyerMeta.kind === 'npc' && buyerMeta.code === 'npc_grocery') {
        // cap = max(share of the NPC order, one active player's "fair share" = budgetPerActivePlayer / price).
        // Without the fair-share floor a lone new farmer could sell only ~0.1 egg/day (ECONOMY.md §8.1).
        const fairShare = buyOrderRow.limitPrice
          ? D(vsom(cfg.npc.budgetPerActivePlayerVsom).toString()).div(buyOrderRow.limitPrice.toString()).toDecimalPlaces(4, Decimal.ROUND_DOWN)
          : D(0);
        const cap = Decimal.max(sellerCap(D(buyOrderRow.quantity), cfg.npc.maxSharePerSellerBp), fairShare);
        const [{ bought }] = await tx
          .select({ bought: sql<string>`COALESCE(SUM(${marketTrades.quantity}), 0)` })
          .from(marketTrades)
          .where(and(eq(marketTrades.buyerOrgId, buyerOrgId), eq(marketTrades.sellerOrgId, sellerOrgId),
            eq(marketTrades.productId, incoming.productId), gte(marketTrades.gameTick, dayStart)));
        const allowance = cap.minus(D(bought));
        if (allowance.lte(0)) continue;
        q = Decimal.min(q, allowance);
      }

      // resting player buyer must be able to pay freight now; otherwise skip (does not block the book)
      if (buy && buyerMeta.kind === 'player' && freight > 0n) {
        const cash = await this.ledger.balance(tx, incoming.worldId, { orgId: buyerOrgId, code: 'cash' });
        if (cash < freight) continue;
      }

      const price = r.limitPrice!;
      const econ = fillEconomics(price, q, cfg.market.feeBp);
      if (econ.amount <= 0n) continue; // dust

      const tradeId = randomUUID();
      const sellOrderId = incoming.side === 'sell' ? incoming.id : r.id;
      const sellWarehouse = incoming.side === 'sell' ? incoming.warehouseId : r.warehouseId;
      const buyWarehouse = incoming.side === 'buy' ? incoming.warehouseId : r.warehouseId;

      const lines = await this.inventory.consumeReserved(tx, 'market_order', sellOrderId, 'trade_out', {
        quantity: q, sourceType: 'market_trade', sourceId: tradeId, gameTick: tick,
      });

      const ship = await this.logistics.createForTrade(tx, {
        worldId: incoming.worldId,
        tradeId,
        productId: incoming.productId,
        fromWarehouseId: sellWarehouse,
        toWarehouseId: buyWarehouse,
        buyerOrgId,
        sellerOrgId,
        lines,
        tick,
        cfg,
      });

      const [trade] = await tx.insert(marketTrades).values({
        id: tradeId,
        worldId: incoming.worldId,
        productId: incoming.productId,
        buyOrderId: buyOrderRow.id,
        sellOrderId,
        buyerOrgId,
        sellerOrgId,
        quantity: qstr(q),
        price,
        amount: econ.amount,
        fee: econ.fee,
        status: 'awaiting_delivery',
        shipmentId: ship.shipmentId,
        gameTick: tick,
      }).returning();
      trades.push(trade);

      // buyer escrow bookkeeping (trade amount stays in escrow until delivery; price improvement refunded now)
      const buyerFilledAfter = D(buyOrderRow.id === incoming.id ? inc.filled : D(r.filled)).plus(q);
      const buyerRemainingAfter = D(buyOrderRow.quantity).minus(buyerFilledAfter);
      const buyerEscrowBefore = buyOrderRow.id === incoming.id ? inc.escrowHeld : r.escrowHeld;
      const buyerUnit = buyOrderRow.id === incoming.id ? incomingUnitEscrow : r.limitPrice!;
      const { newEscrow, refund } = escrowAfterFill(buyerEscrowBefore, buyerUnit, buyerRemainingAfter, econ.amount);
      if (refund > 0n) {
        await this.ledger.post(tx, {
          worldId: incoming.worldId,
          txType: 'market_escrow_refund',
          idempotencyKey: `trade:${tradeId}:refund`,
          referenceType: 'market_trade',
          referenceId: tradeId,
          gameTick: tick,
          postings: [
            { account: { orgId: buyerOrgId, code: 'escrow' }, amount: -refund },
            { account: { orgId: buyerOrgId, code: 'cash' }, amount: refund },
          ],
        });
      }

      // update resting order
      const rFilled = D(r.filled).plus(q);
      await tx.update(marketOrders).set({
        filled: qstr(rFilled),
        status: orderStatusAfter(D(r.quantity), rFilled),
        escrowHeld: r.side === 'buy' ? newEscrow : r.escrowHeld,
        version: sql`${marketOrders.version} + 1`,
      }).where(eq(marketOrders.id, r.id));

      inc = {
        filled: inc.filled.plus(q),
        escrowHeld: incoming.side === 'buy' ? newEscrow : inc.escrowHeld,
      };

      await emit(tx, {
        type: 'MarketTradeCompleted',
        aggregate: 'market_trade',
        aggregateId: tradeId,
        orgId: null,
        worldId: incoming.worldId,
        gameTick: tick,
        payload: {
          tradeId, buyer: buyerOrgId, seller: sellerOrgId, productId: incoming.productId, qty: qstr(q), price,
          amount: econ.amount, fee: econ.fee, shipmentId: ship.shipmentId,
        },
      });
    }

    if (trades.length) {
      await tx.update(marketOrders).set({
        filled: qstr(inc.filled),
        status: orderStatusAfter(incQty, inc.filled),
        escrowHeld: inc.escrowHeld,
        version: sql`${marketOrders.version} + 1`,
      }).where(eq(marketOrders.id, incoming.id));
    }
    return trades;
  }

  freightCost(cfg: EconomyConfig): bigint {
    return shippingQuote(cfg).cost;
  }

  // ───────────── cancel ─────────────

  async cancelOrder(worldId: string, orgId: string, orderId: string): Promise<OrderRow> {
    return this.dbService.tx(async (tx) => {
      const [peek] = await tx.select().from(marketOrders).where(eq(marketOrders.id, orderId));
      if (!peek || peek.worldId !== worldId || peek.orgId !== orgId) throw Errors.notFound('Order');
      await this.lockBook(tx, peek.worldId, peek.productId);
      const [o] = await tx.select().from(marketOrders).where(eq(marketOrders.id, orderId)).for('update');
      if (!OPEN.includes(o.status)) throw Errors.invalidState({ status: o.status });
      const { tick } = await this.currentTick(tx, worldId);
      return this.cancelLocked(tx, o, tick, 'user');
    });
  }

  /** Cancels the open remainder of a locked order: refund escrow / release reservation. */
  async cancelLocked(tx: Tx, o: OrderRow, tick: bigint, reason: string): Promise<OrderRow> {
    if (o.side === 'buy' && o.escrowHeld > 0n) {
      await this.ledger.post(tx, {
        worldId: o.worldId,
        txType: 'market_escrow_refund',
        idempotencyKey: `order:${o.id}:cancel`,
        referenceType: 'market_order',
        referenceId: o.id,
        gameTick: tick,
        memo: `cancel (${reason})`,
        postings: [
          { account: { orgId: o.orgId, code: 'escrow' }, amount: -o.escrowHeld },
          { account: { orgId: o.orgId, code: 'cash' }, amount: o.escrowHeld },
        ],
      });
    }
    if (o.side === 'sell') await this.inventory.release(tx, 'market_order', o.id);
    const [u] = await tx
      .update(marketOrders)
      .set({ status: D(o.filled).gte(D(o.quantity)) ? 'filled' : 'cancelled', escrowHeld: 0n, version: sql`${marketOrders.version} + 1` })
      .where(eq(marketOrders.id, o.id))
      .returning();
    return u;
  }

  // ───────────── reads ─────────────

  async book(worldId: string, sku: string) {
    const db = this.dbService.db as unknown as Tx;
    const p = await this.productBySku(db, sku);
    const rows = await this.dbService.db
      .select({
        side: marketOrders.side,
        price: marketOrders.limitPrice,
        quantity: sql<string>`SUM(${marketOrders.quantity} - ${marketOrders.filled})`,
        orders: sql<number>`COUNT(*)::int`,
      })
      .from(marketOrders)
      .where(and(eq(marketOrders.worldId, worldId), eq(marketOrders.productId, p.id), inArray(marketOrders.status, OPEN),
        sql`${marketOrders.limitPrice} IS NOT NULL`))
      .groupBy(marketOrders.side, marketOrders.limitPrice);
    const lvl = (r: (typeof rows)[number]) => ({ price: r.price!.toString(), quantity: qstr(D(r.quantity)), orders: r.orders });
    const bids = rows.filter((r) => r.side === 'buy').sort((a, b) => (a.price! > b.price! ? -1 : 1)).map(lvl);
    const asks = rows.filter((r) => r.side === 'sell').sort((a, b) => (a.price! < b.price! ? -1 : 1)).map(lvl);
    const cfg = await this.config.get(worldId);
    const band = await this.band(db, worldId, p.id, p.sku, cfg);
    return {
      productId: p.id, sku: p.sku, unit: p.unit,
      reference: band.reference.toString(), band: { low: band.low.toString(), high: band.high.toString() },
      bids, asks,
    };
  }

  async prices(worldId: string, sku: string, limit = 30) {
    const p = await this.productBySku(this.dbService.db as unknown as Tx, sku);
    const rows = await this.dbService.db
      .select()
      .from(marketPrices)
      .where(and(eq(marketPrices.worldId, worldId), eq(marketPrices.productId, p.id)))
      .orderBy(desc(marketPrices.gameDay))
      .limit(Math.min(Math.max(limit, 1), 365));
    return {
      productId: p.id, sku: p.sku, interval: 'day',
      data: rows.reverse().map((r) => ({
        gameDay: r.gameDay.toString(), open: r.open.toString(), high: r.high.toString(), low: r.low.toString(),
        close: r.close.toString(), volume: qstr(D(r.volume)),
      })),
    };
  }

  async ordersForOrg(worldId: string, orgId: string, opts: { status?: string; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const conds = [eq(marketOrders.worldId, worldId), eq(marketOrders.orgId, orgId)];
    if (opts.status) conds.push(eq(marketOrders.status, opts.status));
    const orders = await this.dbService.db.select().from(marketOrders).where(and(...conds))
      .orderBy(desc(marketOrders.createdAt)).limit(limit);
    const trades = await this.dbService.db.select().from(marketTrades)
      .where(and(eq(marketTrades.worldId, worldId), or(eq(marketTrades.buyerOrgId, orgId), eq(marketTrades.sellerOrgId, orgId))))
      .orderBy(desc(marketTrades.createdAt)).limit(limit);
    return { orders: orders.map(serializeOrder), trades: trades.map(serializeTrade) };
  }
}

export function serializeOrder(o: OrderRow) {
  return {
    id: o.id, productId: o.productId, side: o.side, type: o.type,
    limitPrice: o.limitPrice === null ? null : o.limitPrice.toString(),
    quantity: qstr(D(o.quantity)), filled: qstr(D(o.filled)), minQuality: o.minQuality, warehouseId: o.warehouseId,
    escrowHeld: o.escrowHeld.toString(), status: o.status, version: o.version, createdAt: o.createdAt,
  };
}

export function serializeTrade(t: TradeRow) {
  return {
    id: t.id, productId: t.productId, buyOrderId: t.buyOrderId, sellOrderId: t.sellOrderId,
    buyerOrgId: t.buyerOrgId, sellerOrgId: t.sellerOrgId, quantity: qstr(D(t.quantity)),
    price: t.price.toString(), amount: t.amount.toString(), fee: t.fee.toString(), status: t.status,
    shipmentId: t.shipmentId, gameTick: t.gameTick.toString(), createdAt: t.createdAt,
  };
}
