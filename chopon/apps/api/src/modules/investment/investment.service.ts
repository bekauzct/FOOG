import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { AppError, Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import { D, Decimal, mulPrice, qstr, vsom } from '../../common/money';
import { animalBatches, animalBreeds, buildings, gameClock, organizations, warehouses } from '../../db/schema';
import { AnimalsService } from '../animals/animals.service';
import { CONFIG_API, ConfigApi } from '../config/economy-config';
import { CATALOG_API, CatalogApi, INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';

export const starterKitAlreadyClaimed = () =>
  new AppError('starter_kit_already_claimed', 409, 'Boshlang‘ich to‘plam allaqachon olingan');

export interface StarterKitResult {
  batchId: string;
  bonus: bigint;
  henPrice: bigint;
  feedQuantity: Decimal;
  feedPrice: bigint;
  total: bigint;
  cashAfter: bigint;
  gameTick: bigint;
}

interface WorldPlaces {
  hatcheryOrg: string;
  feedMillOrg: string;
  farmOrg: string;
  hatcheryWh: string;
  feedMillWh: string;
  farmFeedWh: string;
  farmEggsWh: string;
  henhouse: string;
}

@Injectable()
export class InvestmentService {
  constructor(
    private readonly dbService: DbService,
    @Inject(LEDGER_API) private readonly ledger: LedgerApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CATALOG_API) private readonly catalog: CatalogApi,
    @Inject(CONFIG_API) private readonly config: ConfigApi,
    private readonly animals: AnimalsService,
  ) {}

  /** Resolves the seeded NPC orgs / warehouses / henhouse of a world (seedWorld creates them by stable codes). */
  private async places(tx: Tx, worldId: string): Promise<WorldPlaces> {
    const orgs = await tx
      .select({ id: organizations.id, code: organizations.code })
      .from(organizations)
      .where(and(eq(organizations.worldId, worldId), inArray(organizations.code, ['npc_hatchery', 'npc_feed_mill', 'npc_farm'])));
    const byCode = new Map(orgs.map((o) => [o.code, o.id]));
    const hatcheryOrg = byCode.get('npc_hatchery');
    const feedMillOrg = byCode.get('npc_feed_mill');
    const farmOrg = byCode.get('npc_farm');
    if (!hatcheryOrg || !feedMillOrg || !farmOrg) throw Errors.invalidState({ reason: 'world_not_seeded' });

    const whs = await tx
      .select({ id: warehouses.id, orgId: warehouses.orgId, type: warehouses.warehouseType, storage: warehouses.storageClass })
      .from(warehouses)
      .where(inArray(warehouses.orgId, [hatcheryOrg, feedMillOrg, farmOrg]))
      .orderBy(warehouses.createdAt);
    const pick = (org: string, f: (w: (typeof whs)[number]) => boolean) => whs.find((w) => w.orgId === org && f(w))?.id;
    const [henhouse] = await tx
      .select({ id: buildings.id })
      .from(buildings)
      .where(and(eq(buildings.orgId, farmOrg), eq(buildings.buildingType, 'henhouse'), eq(buildings.status, 'active')))
      .orderBy(buildings.createdAt)
      .limit(1);
    const p = {
      hatcheryOrg,
      feedMillOrg,
      farmOrg,
      hatcheryWh: pick(hatcheryOrg, (w) => w.storage === 'live') ?? pick(hatcheryOrg, () => true),
      feedMillWh: pick(feedMillOrg, (w) => w.type === 'feed') ?? pick(feedMillOrg, () => true),
      farmFeedWh: pick(farmOrg, (w) => w.type === 'feed'),
      farmEggsWh: pick(farmOrg, (w) => w.type === 'cold'),
      henhouse: henhouse?.id,
    };
    for (const [k, v] of Object.entries(p)) if (!v) throw Errors.invalidState({ reason: 'world_not_seeded', missing: k });
    return p as WorldPlaces;
  }

  /**
   * Starter kit (ECONOMY §6), one transaction:
   *  (a) one-time bonus system:mint → org cash (once per USER: key starter-bonus:<userId>);
   *  (b) 1 layer hen from npc_hatchery (genesis at hatchery → trade_out → animal_batches row at npc_farm henhouse);
   *  (c) starterFeedDays × feedKgPerDay kg feed from npc_feed_mill (genesis → reserve → trade_out → purchase into
   *      the farm feed warehouse, owned by the investor, cost basis = price paid).
   */
  async claimStarterKit(userId: string, orgId: string, worldId: string): Promise<StarterKitResult> {
    const cfg = await this.config.get(worldId);
    const breed = cfg.starter.animalBreed;
    const p = cfg.animals[breed];
    if (!p) throw Errors.invalidState({ reason: 'breed_not_configured', breed });
    const feedSku = cfg.starter.feedSku;
    const feedUnitVsom = cfg.products[feedSku]?.npcBasePriceVsom;
    if (feedUnitVsom === undefined) throw Errors.invalidState({ reason: 'feed_price_not_configured', feedSku });

    return this.dbService.tx(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'chopon:starter:' + userId}))`);
      const [org] = await tx.select({ kind: organizations.kind, worldId: organizations.worldId }).from(organizations).where(eq(organizations.id, orgId));
      if (!org || org.worldId !== worldId) throw Errors.orgAccessDenied();
      if (org.kind !== 'player') throw Errors.forbidden();

      const places = await this.places(tx, worldId);
      const [clock] = await tx.select({ t: gameClock.currentTick }).from(gameClock).where(eq(gameClock.worldId, worldId));
      const tick = clock?.t ?? 0n;
      const cash = { orgId, code: 'cash' };

      // (a) bonus — once per user
      const bonus = vsom(cfg.starter.bonusVsom);
      const posted = await this.ledger.post(tx, {
        worldId,
        txType: 'starter_bonus',
        idempotencyKey: `starter-bonus:${userId}`,
        referenceType: 'organization',
        referenceId: orgId,
        gameTick: tick,
        memo: 'Boshlang‘ich bonus',
        postings: [
          { account: { system: 'mint' }, amount: -bonus },
          { account: cash, amount: bonus },
        ],
      });
      if (posted.replayed) throw starterKitAlreadyClaimed();

      // (b) hen
      const headCount = 1n;
      const henPrice = vsom(p.priceVsom) * headCount;
      const henProductId = (await this.catalog.productBySku(tx, p.productSku)).id;
      const henSaleId = randomUUID();
      await this.inventory.receive(tx, {
        orgId: places.hatcheryOrg,
        warehouseId: places.hatcheryWh,
        productId: henProductId,
        quantity: D(headCount.toString()),
        costBasis: 0n,
        producedTick: tick,
        reason: 'genesis',
        sourceType: 'starter_kit',
        sourceId: henSaleId,
        gameTick: tick,
      });
      await this.inventory.reserve(tx, {
        orgId: places.hatcheryOrg,
        warehouseId: places.hatcheryWh,
        productId: henProductId,
        quantity: D(headCount.toString()),
        holderType: 'market_order',
        holderId: henSaleId,
      });
      await this.inventory.consumeReserved(tx, 'market_order', henSaleId, 'trade_out', { sourceType: 'starter_kit', sourceId: henSaleId, gameTick: tick });
      await this.ledger.post(tx, {
        worldId,
        txType: 'animal_purchase',
        idempotencyKey: `starter-kit:${userId}:hen`,
        referenceType: 'starter_kit',
        referenceId: henSaleId,
        gameTick: tick,
        memo: 'Tuxumchi tovuq xaridi (boshlang‘ich to‘plam)',
        postings: [
          { account: cash, amount: -henPrice },
          { account: { orgId: places.hatcheryOrg, code: 'cash' }, amount: henPrice },
        ],
      });
      const [breedRow] = await tx.select({ id: animalBreeds.id }).from(animalBreeds).where(eq(animalBreeds.code, breed));
      if (!breedRow) throw Errors.invalidState({ reason: 'breed_not_seeded', breed });
      const [batch] = await tx
        .insert(animalBatches)
        .values({
          worldId,
          orgId,
          hostOrgId: places.farmOrg,
          breedId: breedRow.id,
          buildingId: places.henhouse,
          feedWarehouseId: places.farmFeedWh,
          outputWarehouseId: places.farmEggsWh,
          headCount,
          purchaseCost: henPrice,
          autoFeed: true,
        })
        .returning({ id: animalBatches.id });

      // (c) feed
      const feedQty = D(p.feedKgPerDay).mul(cfg.starter.starterFeedDays);
      const feedPrice = mulPrice(vsom(feedUnitVsom), feedQty);
      const feedProductId = (await this.catalog.productBySku(tx, feedSku)).id;
      const feedSaleId = randomUUID();
      await this.inventory.receive(tx, {
        orgId: places.feedMillOrg,
        warehouseId: places.feedMillWh,
        productId: feedProductId,
        quantity: feedQty,
        costBasis: 0n,
        producedTick: tick,
        reason: 'genesis',
        sourceType: 'starter_kit',
        sourceId: feedSaleId,
        gameTick: tick,
      });
      await this.inventory.reserve(tx, {
        orgId: places.feedMillOrg,
        warehouseId: places.feedMillWh,
        productId: feedProductId,
        quantity: feedQty,
        holderType: 'market_order',
        holderId: feedSaleId,
      });
      const lines = await this.inventory.consumeReserved(tx, 'market_order', feedSaleId, 'trade_out', {
        sourceType: 'starter_kit',
        sourceId: feedSaleId,
        gameTick: tick,
      });
      const expiries = lines.map((l) => l.expiresTick).filter((e): e is bigint => e !== null);
      const expiresTick = expiries.length ? expiries.reduce((a, b) => (b < a ? b : a)) : null;
      await this.ledger.post(tx, {
        worldId,
        txType: 'feed_purchase',
        idempotencyKey: `starter-kit:${userId}:feed`,
        referenceType: 'starter_kit',
        referenceId: feedSaleId,
        gameTick: tick,
        memo: `Yem xaridi ${qstr(feedQty)} kg (boshlang‘ich to‘plam)`,
        postings: [
          { account: cash, amount: -feedPrice },
          { account: { orgId: places.feedMillOrg, code: 'cash' }, amount: feedPrice },
        ],
      });
      await this.inventory.receive(tx, {
        orgId,
        warehouseId: places.farmFeedWh,
        productId: feedProductId,
        quantity: feedQty,
        costBasis: feedPrice,
        producedTick: tick,
        expiresTick,
        reason: 'purchase',
        sourceType: 'starter_kit',
        sourceId: feedSaleId,
        gameTick: tick,
      });

      await emit(tx, {
        type: 'AnimalPurchased',
        aggregate: 'animal_batch',
        aggregateId: batch.id,
        orgId,
        worldId,
        gameTick: tick,
        payload: {
          batchId: batch.id,
          breed,
          headCount,
          price: henPrice,
          sellerOrgId: places.hatcheryOrg,
          hostOrgId: places.farmOrg,
          starterKit: true,
          feed: { productId: feedProductId, quantity: qstr(feedQty), price: feedPrice, sellerOrgId: places.feedMillOrg },
        },
      });

      const cashAfter = await this.ledger.balance(tx, worldId, cash);
      return { batchId: batch.id, bonus, henPrice, feedQuantity: feedQty, feedPrice, total: henPrice + feedPrice, cashAfter, gameTick: tick };
    });
  }

  async portfolio(orgId: string, worldId: string) {
    const db = this.dbService.db;
    const [clock] = await db.select().from(gameClock).where(eq(gameClock.worldId, worldId));
    const tick = clock?.currentTick ?? 0n;
    const tpd = BigInt(clock?.ticksPerGameDay ?? 24);
    const dayStart = (tick / tpd) * tpd + 1n; // ticks of the current (unfinished) game day
    const cash = await db.transaction((tx) => this.ledger.balance(tx as Tx, worldId, { orgId, code: 'cash' }));

    const rows = await this.animals.listForOrg(orgId);
    const assets = [];
    let assetsValue = 0n;
    for (const r of rows.filter((x) => x.status === 'alive')) {
      const v = await this.animals.view(worldId, r, Number(tpd));
      assetsValue += BigInt(v.marketValue);
      assets.push({
        batchId: r.id,
        breed: r.breed,
        headCount: v.headCount,
        purchaseCost: v.purchaseCost,
        marketValue: v.marketValue,
        productivityBp: v.productivityBp,
        healthBp: v.healthBp,
        status: r.status,
      });
    }

    const inv = await db.execute<{ sku: string; unit: string; qty: string; cost: string }>(sql`
      SELECT p.sku, p.unit, SUM(b.quantity)::text AS qty, SUM(b.cost_basis)::text AS cost
      FROM inventory_batches b JOIN products p ON p.id = b.product_id
      WHERE b.org_id = ${orgId} AND b.quantity > 0
      GROUP BY p.sku, p.unit ORDER BY p.sku`);
    const inventoryValue = inv.rows.reduce((s, r) => s + BigInt(r.cost), 0n);

    // Cash flows of the org (read model over the ledger). Capital = starter bonus; purchases of animals are asset swaps.
    const flows = await db.execute<{ tx_type: string; today: boolean; amount: string }>(sql`
      SELECT x.tx_type, x.today, SUM(x.amount)::text AS amount FROM (
        SELECT j.tx_type, (COALESCE(j.game_tick, 0) >= ${dayStart.toString()}::bigint) AS today, p.amount
        FROM ledger_postings p
        JOIN ledger_accounts a ON a.id = p.account_id
        JOIN journal_entries j ON j.id = p.entry_id
        WHERE a.org_id = ${orgId} AND a.code = 'cash') x
      GROUP BY x.tx_type, x.today`);
    let capitalIn = 0n, todayRevenue = 0n, todayExpense = 0n, totalRevenue = 0n, totalExpense = 0n;
    for (const f of flows.rows) {
      const amt = BigInt(f.amount);
      if (f.tx_type === 'starter_bonus') {
        capitalIn += amt;
        continue;
      }
      if (f.tx_type === 'animal_purchase') continue;
      if (amt > 0n) {
        totalRevenue += amt;
        if (f.today) todayRevenue += amt;
      } else {
        totalExpense += -amt;
        if (f.today) todayExpense += -amt;
      }
    }
    const equity = cash + assetsValue + inventoryValue;
    return {
      cash: cash.toString(),
      assets,
      assetsValue: assetsValue.toString(),
      inventory: inv.rows.map((r) => ({ sku: r.sku, unit: r.unit, quantity: D(r.qty).toFixed(4), costBasis: r.cost })),
      inventoryValue: inventoryValue.toString(),
      todayRevenue: todayRevenue.toString(),
      todayExpense: todayExpense.toString(),
      totalRevenue: totalRevenue.toString(),
      totalExpense: totalExpense.toString(),
      capitalIn: capitalIn.toString(),
      equity: equity.toString(),
      pnl: (equity - capitalIn).toString(),
      gameTick: tick.toString(),
    };
  }
}
