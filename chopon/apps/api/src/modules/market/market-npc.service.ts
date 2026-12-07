/**
 * NPC market participants (ECONOMY.md §7, §8.1).
 *
 * npc_grocery: once per game day keeps ONE open buy order for `egg`:
 *   price  = npcPrice(base, demand, supply) clamped by the band (and by the live reference band so it is valid)
 *   budget = npc.budgetPerActivePlayerVsom × active player orgs (kind 'player' with any trade or live animal batch)
 *   funding: system:npc_budget → npc_grocery cash (faucet, ledger key npc:<world>:<day>:grocery:budget);
 *   leftovers of the previous day (cancelled order escrow + unspent cash) are swept back to system:npc_budget,
 *   so the grocery never holds more than one day of budget. Per-seller cap is enforced in matching.
 * npc_feed_mill: keeps one sell order of `layer_feed` at base price (clamped to band) backed by genesis stock
 *   topped up to FEED_MILL_TARGET_STOCK units each day (inventory receive reason 'genesis', then reserve).
 *
 * Idempotent per (world, game day): the daily faucet ledger key acts as the guard.
 */
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { D, Decimal, mulPrice, qstr, vsom } from '../../common/money';
import { gameClock, marketOrders, organizations, warehouses } from '../../db/schema';
import { CONFIG_API, ConfigApi, EconomyConfig } from '../config/economy-config';
import { INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';
import { inBand } from './market.math';
import { MarketService } from './market.service';
import { npcPrice } from './npc-pricing';

/** Feed mill genesis stock target (units of layer_feed). Request: move to config (npc.feedMillStockKg). */
export const FEED_MILL_TARGET_STOCK = D(1000);

const OPEN = ['open', 'partially_filled'];

export interface NpcRunResult {
  skipped: boolean;
  activePlayers: number;
  groceryOrderId?: string;
  groceryPrice?: bigint;
  groceryQty?: string;
  feedOrderId?: string;
}

@Injectable()
export class MarketNpcService {
  constructor(
    private readonly dbService: DbService,
    private readonly market: MarketService,
    @Inject(LEDGER_API) private readonly ledger: LedgerApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CONFIG_API) private readonly config: ConfigApi,
  ) {}

  /** Runs the NPC daily refresh for the given (or current) game day. */
  async runDaily(worldId: string, gameDay?: bigint): Promise<NpcRunResult> {
    return this.dbService.tx(async (tx) => {
      const [clock] = await tx.select().from(gameClock).where(eq(gameClock.worldId, worldId));
      const tick = clock?.currentTick ?? 0n;
      const tpd = BigInt(clock?.ticksPerGameDay ?? 24);
      const day = gameDay ?? tick / tpd;
      const cfg = await this.config.get(worldId);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'npc:' + worldId}))`);

      const grocery = await this.org(tx, worldId, 'npc_grocery');
      const feedMill = await this.org(tx, worldId, 'npc_feed_mill');
      const activePlayers = await this.activePlayers(tx, worldId);
      const res: NpcRunResult = { skipped: false, activePlayers };

      // ── grocery ──
      if (grocery && cfg.products.egg) {
        const budget = vsom(cfg.npc.budgetPerActivePlayerVsom) * BigInt(activePlayers);
        const budgetKey = `npc:${worldId}:${day}:grocery:budget`;
        if (budget > 0n) {
          const posted = await this.ledger.post(tx, {
            worldId, txType: 'npc_budget', idempotencyKey: budgetKey, referenceType: 'organization', referenceId: grocery,
            gameTick: tick, memo: `NPC grocery daily budget day ${day} (${activePlayers} active players)`,
            postings: [
              { account: { system: 'npc_budget' }, amount: -budget },
              { account: { orgId: grocery, code: 'cash' }, amount: budget },
            ],
          });
          if (posted.replayed) return { ...res, skipped: true };
        }
        await this.cancelOpen(tx, worldId, grocery, tick);
        // sweep leftovers (everything above today's budget) back to the NPC budget pool
        const cash = await this.ledger.balance(tx, worldId, { orgId: grocery, code: 'cash' });
        const leftover = cash - budget;
        if (leftover > 0n) {
          await this.ledger.post(tx, {
            worldId, txType: 'npc_budget_sweep', idempotencyKey: `npc:${worldId}:${day}:grocery:sweep`,
            referenceType: 'organization', referenceId: grocery, gameTick: tick,
            postings: [
              { account: { orgId: grocery, code: 'cash' }, amount: -leftover },
              { account: { system: 'npc_budget' }, amount: leftover },
            ],
          });
        }
        if (budget > 0n) {
          const egg = await this.market.productBySku(tx, 'egg');
          const price = await this.groceryPrice(tx, worldId, egg.id, cfg, budget, Number(tpd), clock?.realSecondsPerTick ?? 150);
          const qty = D(budget.toString()).div(price.toString()).toDecimalPlaces(4, Decimal.ROUND_DOWN);
          const wh = await this.warehouse(tx, grocery);
          if (qty.gt(0) && wh) {
            const r = await this.market.placeOrderTx(tx, {
              worldId, orgId: grocery, productId: egg.id, side: 'buy', type: 'limit', quantity: qty, limitPrice: price,
              warehouseId: wh, minQuality: 0, internal: true,
            });
            Object.assign(res, { groceryOrderId: r.order.id, groceryPrice: price, groceryQty: qstr(qty) });
          }
        }
      }

      // ── feed mill ──
      if (feedMill && cfg.products.layer_feed) {
        const feed = await this.market.productBySku(tx, 'layer_feed');
        const wh = await this.warehouse(tx, feedMill);
        if (wh) {
          await this.cancelOpen(tx, worldId, feedMill, tick);
          const have = await this.inventory.available(tx, feedMill, wh, feed.id);
          const base = vsom(cfg.products.layer_feed.npcBasePriceVsom);
          if (have.lt(FEED_MILL_TARGET_STOCK)) {
            const add = FEED_MILL_TARGET_STOCK.minus(have);
            await this.inventory.receive(tx, {
              orgId: feedMill, warehouseId: wh, productId: feed.id, quantity: add, costBasis: mulPrice(base, add),
              producedTick: tick, reason: 'genesis', sourceType: 'npc_daily', gameTick: tick,
            });
          }
          const band = await this.market.band(tx, worldId, feed.id, 'layer_feed', cfg);
          const price = clampToBand(base, band);
          const stock = await this.inventory.available(tx, feedMill, wh, feed.id);
          const r = await this.market.placeOrderTx(tx, {
            worldId, orgId: feedMill, productId: feed.id, side: 'sell', type: 'limit', quantity: stock,
            limitPrice: price, warehouseId: wh, minQuality: 0, internal: true,
          });
          res.feedOrderId = r.order.id;
        }
      }
      return res;
    });
  }

  private async groceryPrice(
    tx: Tx, worldId: string, productId: string, cfg: EconomyConfig, budget: bigint, ticksPerDay: number, secPerTick: number,
  ): Promise<bigint> {
    const base = vsom(cfg.products.egg.npcBasePriceVsom);
    const [{ buyQty }] = await tx
      .select({ buyQty: sql<string>`COALESCE(SUM(${marketOrders.quantity} - ${marketOrders.filled}), 0)` })
      .from(marketOrders)
      .innerJoin(organizations, eq(organizations.id, marketOrders.orgId))
      .where(and(eq(marketOrders.worldId, worldId), eq(marketOrders.productId, productId), eq(marketOrders.side, 'buy'),
        inArray(marketOrders.status, OPEN), eq(organizations.kind, 'player')));
    const windowSec = 3 * ticksPerDay * secPerTick; // last 3 game days in real time
    const [{ sellQty }] = await tx
      .select({ sellQty: sql<string>`COALESCE(SUM(${marketOrders.quantity}), 0)` })
      .from(marketOrders)
      .innerJoin(organizations, eq(organizations.id, marketOrders.orgId))
      .where(and(eq(marketOrders.worldId, worldId), eq(marketOrders.productId, productId), eq(marketOrders.side, 'sell'),
        eq(organizations.kind, 'player'), gte(marketOrders.createdAt, sql`now() - make_interval(secs => ${windowSec})`)));
    const demand = D(budget.toString()).div(base.toString()).plus(D(buyQty));
    const p = npcPrice({
      basePrice: base, demand, supply: D(sellQty), priceBandBp: cfg.market.priceBandBp,
      elasticityBp: (cfg.npc as { elasticityBp?: number }).elasticityBp,
    });
    return clampToBand(p, await this.market.band(tx, worldId, productId, 'egg', cfg));
  }

  private async cancelOpen(tx: Tx, worldId: string, orgId: string, tick: bigint) {
    const open = await tx.select().from(marketOrders)
      .where(and(eq(marketOrders.worldId, worldId), eq(marketOrders.orgId, orgId), inArray(marketOrders.status, OPEN)))
      .orderBy(marketOrders.id).for('update');
    for (const o of open) await this.market.cancelLocked(tx, o, tick, 'npc_daily');
  }

  /** Player orgs with any trade or live animal batch. */
  async activePlayers(tx: Tx, worldId: string): Promise<number> {
    const r = await tx.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM organizations o
      WHERE o.world_id = ${worldId} AND o.kind = 'player' AND (
        EXISTS (SELECT 1 FROM market_trades t WHERE t.buyer_org_id = o.id OR t.seller_org_id = o.id)
        OR EXISTS (SELECT 1 FROM animal_batches a WHERE a.org_id = o.id AND a.status = 'alive'))`);
    return Number(r.rows[0]?.n ?? 0);
  }

  private async org(tx: Tx, worldId: string, code: string): Promise<string | null> {
    const [o] = await tx.select({ id: organizations.id }).from(organizations)
      .where(and(eq(organizations.worldId, worldId), eq(organizations.code, code)));
    return o?.id ?? null;
  }

  private async warehouse(tx: Tx, orgId: string): Promise<string | null> {
    const [w] = await tx.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.orgId, orgId))
      .orderBy(warehouses.createdAt).limit(1);
    return w?.id ?? null;
  }
}

function clampToBand(p: bigint, band: { low: bigint; high: bigint }): bigint {
  if (inBand(p, band as any)) return p;
  return p < band.low ? band.low : band.high;
}
