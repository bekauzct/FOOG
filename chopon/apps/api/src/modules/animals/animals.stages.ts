import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, between, eq, gt, sql } from 'drizzle-orm';
import type { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { emit } from '../../common/events/outbox';
import { D, Decimal, qstr, vsom } from '../../common/money';
import type { TickContext, TickStage } from '../../common/sim/tick-stage';
import { animalBatches, animalBreeds, animalProductionRecords, feedingRecords, journalEntries, notifications } from '../../db/schema';
import { CONFIG_API, ConfigApi, EconomyConfig } from '../config/economy-config';
import { CATALOG_API, CatalogApi, INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';
import { waterInterruptedBetween, waterSupplyRatio } from '../utilities/water';
import {
  dayOutput, dayPosition, dayStartTick, evaluateDay, STRESS_UNPAID_FEE_BP, STRESS_UTILITY_OUTAGE_BP, tickAllocation,
} from './animal-model';

type BatchRow = typeof animalBatches.$inferSelect;
type BreedParams = EconomyConfig['animals'][string];

/** Alive batch ids of a world with their breed code, in id order. */
async function aliveBatches(dbs: DbService, worldId: string): Promise<{ id: string; breed: string }[]> {
  return dbs.db
    .select({ id: animalBatches.id, breed: animalBreeds.code })
    .from(animalBatches)
    .innerJoin(animalBreeds, eq(animalBreeds.id, animalBatches.breedId))
    .where(and(eq(animalBatches.worldId, worldId), eq(animalBatches.status, 'alive')))
    .orderBy(asc(animalBatches.id));
}

async function lockBatch(tx: Tx, id: string): Promise<BatchRow | undefined> {
  const [b] = await tx.select().from(animalBatches).where(eq(animalBatches.id, id)).for('update');
  return b;
}

class SkuCache {
  private m = new Map<string, string>();
  constructor(private readonly catalog: CatalogApi) {}
  async id(tx: Tx, sku: string): Promise<string> {
    let v = this.m.get(sku);
    if (!v) {
      v = (await this.catalog.productBySku(tx, sku)).id;
      this.m.set(sku, v);
    }
    return v;
  }
}

/**
 * Stage 'animals.consumption' (40): every tick, each alive batch eats its tick share of the daily need from its feed
 * warehouse (auto-feed, FEFO, partial allowed) and drinks metered water. feeding_records(batch, tick) is the
 * idempotency key.
 */
@Injectable()
export class AnimalConsumptionStage implements TickStage {
  readonly name = 'animals.consumption';
  readonly order = 40;
  private readonly log = new Logger('AnimalConsumptionStage');

  constructor(
    @Inject(CONFIG_API) private readonly config: ConfigApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CATALOG_API) private readonly catalog: CatalogApi,
  ) {}

  async run(dbs: DbService, ctx: TickContext): Promise<void> {
    const cfg = await this.config.get(ctx.worldId);
    const skus = new SkuCache(this.catalog);
    const pos = dayPosition(ctx.tick, ctx.ticksPerGameDay);
    for (const { id, breed } of await aliveBatches(dbs, ctx.worldId)) {
      const p = cfg.animals[breed];
      if (!p) {
        this.log.warn(`no config for breed ${breed}; batch ${id} skipped`);
        continue;
      }
      await dbs.tx(async (tx) => {
        const b = await lockBatch(tx, id);
        if (!b || b.status !== 'alive') return;
        const [done] = await tx
          .select({ id: feedingRecords.id })
          .from(feedingRecords)
          .where(and(eq(feedingRecords.batchId, id), eq(feedingRecords.gameTick, ctx.tick)));
        if (done) return;

        const head = D(b.headCount.toString());
        const feedNeed = tickAllocation(head.mul(p.feedKgPerDay), pos, ctx.ticksPerGameDay);
        const waterNeed = tickAllocation(head.mul(p.waterLPerDay), pos, ctx.ticksPerGameDay);

        let feedGiven = D(0);
        if (b.autoFeed && feedNeed.gt(0)) {
          const productId = await skus.id(tx, p.feedSku);
          const avail = await this.inventory.available(tx, b.orgId, b.feedWarehouseId, productId);
          if (avail.gt(0)) {
            const r = await this.inventory.consume(tx, {
              orgId: b.orgId,
              warehouseId: b.feedWarehouseId,
              productId,
              quantity: feedNeed,
              strategy: 'FEFO',
              reason: 'feed',
              sourceType: 'animal_batch',
              sourceId: b.id,
              gameTick: ctx.tick,
              allowPartial: true,
            });
            feedGiven = r.consumed;
          }
        }
        const supply = await waterSupplyRatio(tx, b.buildingId, ctx.tick);
        const waterGiven = waterNeed.mul(supply).toDecimalPlaces(4, Decimal.ROUND_DOWN);

        await tx.insert(feedingRecords).values({ batchId: id, feedKg: qstr(feedGiven), waterL: qstr(waterGiven), gameTick: ctx.tick });
        await tx
          .update(animalBatches)
          .set({
            dayFeedGiven: qstr(D(b.dayFeedGiven).plus(feedGiven)),
            dayWaterGiven: qstr(D(b.dayWaterGiven).plus(waterGiven)),
            ageTicks: b.ageTicks + 1n,
            version: b.version + 1,
          })
          .where(eq(animalBatches.id, id));
      });
    }
  }
}

/**
 * Stage 'animals.productivity' (50), day end only: evaluates the day (ECONOMY §5) from feeding_records,
 * receives whole output units into the owner's batch in the output warehouse (cost = feed consumed since the
 * previous output), carries the fraction. animal_production_records(batch, gameDay) is the idempotency key.
 */
@Injectable()
export class AnimalProductivityStage implements TickStage {
  readonly name = 'animals.productivity';
  readonly order = 50;
  private readonly log = new Logger('AnimalProductivityStage');

  constructor(
    @Inject(CONFIG_API) private readonly config: ConfigApi,
    @Inject(INVENTORY_API) private readonly inventory: InventoryApi,
    @Inject(CATALOG_API) private readonly catalog: CatalogApi,
  ) {}

  async run(dbs: DbService, ctx: TickContext): Promise<void> {
    if (!ctx.isDayEnd) return;
    const cfg = await this.config.get(ctx.worldId);
    const skus = new SkuCache(this.catalog);
    for (const { id, breed } of await aliveBatches(dbs, ctx.worldId)) {
      const p = cfg.animals[breed];
      if (!p) continue;
      await dbs.tx((tx) => this.settleDay(tx, ctx, id, p, skus));
    }
  }

  private async settleDay(tx: Tx, ctx: TickContext, id: string, p: BreedParams, skus: SkuCache): Promise<void> {
    const b = await lockBatch(tx, id);
    if (!b || b.status !== 'alive') return;
    const [done] = await tx
      .select({ id: animalProductionRecords.id })
      .from(animalProductionRecords)
      .where(and(eq(animalProductionRecords.batchId, id), eq(animalProductionRecords.gameDay, ctx.gameDay)));
    if (done) return;

    const tpd = ctx.ticksPerGameDay;
    const start = dayStartTick(ctx.tick, tpd);
    const recs = await tx
      .select({ feedKg: feedingRecords.feedKg, waterL: feedingRecords.waterL, gameTick: feedingRecords.gameTick })
      .from(feedingRecords)
      .where(and(eq(feedingRecords.batchId, id), between(feedingRecords.gameTick, start, ctx.tick)));
    if (!recs.length) return; // not present during this day

    const head = D(b.headCount.toString());
    const dailyFeed = head.mul(p.feedKgPerDay);
    const dailyWater = head.mul(p.waterLPerDay);
    let feedNeeded = D(0), feedGiven = D(0), waterNeeded = D(0), waterGiven = D(0);
    for (const r of recs) {
      const k = dayPosition(r.gameTick, tpd);
      feedNeeded = feedNeeded.plus(tickAllocation(dailyFeed, k, tpd));
      waterNeeded = waterNeeded.plus(tickAllocation(dailyWater, k, tpd));
      feedGiven = feedGiven.plus(D(r.feedKg));
      waterGiven = waterGiven.plus(D(r.waterL));
    }
    const outage = await waterInterruptedBetween(tx, b.buildingId, start, ctx.tick);
    const prev = { healthBp: b.healthBp, hungerBp: b.hungerBp, thirstBp: b.thirstBp, stressBp: b.stressBp };
    const res = evaluateDay(prev, {
      feedNeeded,
      feedGiven,
      waterNeeded,
      waterGiven,
      ageDays: Number(b.ageTicks / BigInt(tpd)),
      productiveFromDay: p.productiveFromDay,
      declineFromDay: p.declineFromDay,
      productiveUntilDay: (p as { productiveUntilDay?: number }).productiveUntilDay,
      extraStressBp: outage ? STRESS_UTILITY_OUTAGE_BP : 0,
    });
    const out = dayOutput(b.headCount, D(p.outputPerDay), res.productivityBp, D(b.productAccum));

    let movementId: string | null = null;
    const productId = await skus.id(tx, p.outputSku);
    if (out.whole.gt(0)) {
      const costBasis = await this.feedCostSinceLastOutput(tx, id, ctx.tick, tpd);
      const r = await this.inventory.receive(tx, {
        orgId: b.orgId,
        warehouseId: b.outputWarehouseId,
        productId,
        quantity: out.whole,
        costBasis,
        producedTick: ctx.tick,
        reason: 'animal_product',
        sourceType: 'animal_batch',
        sourceId: id,
        gameTick: ctx.tick,
      });
      movementId = r.movementId;
      await emit(tx, {
        type: 'AnimalProductGenerated',
        aggregate: 'animal_batch',
        aggregateId: id,
        orgId: b.orgId,
        worldId: ctx.worldId,
        gameTick: ctx.tick,
        payload: { batchId: id, productId, qty: qstr(out.whole), batchInventoryId: r.batchId, costBasis, gameDay: ctx.gameDay },
      });
    }
    await tx.insert(animalProductionRecords).values({ batchId: id, productId, quantity: qstr(out.whole), movementId, gameDay: ctx.gameDay });

    const status = res.dead ? 'dead' : 'alive';
    await tx
      .update(animalBatches)
      .set({
        healthBp: res.healthBp,
        hungerBp: res.hungerBp,
        thirstBp: res.thirstBp,
        stressBp: res.stressBp,
        productivityBp: res.productivityBp,
        productAccum: qstr(out.carry),
        dayFeedGiven: '0',
        dayWaterGiven: '0',
        status,
        version: b.version + 1,
      })
      .where(eq(animalBatches.id, id));

    await emit(tx, {
      type: 'AnimalFed',
      aggregate: 'animal_batch',
      aggregateId: id,
      orgId: b.orgId,
      worldId: ctx.worldId,
      gameTick: ctx.tick,
      payload: { batchId: id, gameDay: ctx.gameDay, kg: qstr(feedGiven), kgNeeded: qstr(feedNeeded), waterL: qstr(waterGiven), waterNeeded: qstr(waterNeeded) },
    });
    if (res.healthBp !== b.healthBp || res.dead || res.productivityBp !== b.productivityBp) {
      const cause = res.dead ? 'starvation' : res.fedRatio.lt(1) ? 'hunger' : res.wateredRatio.lt(1) ? 'thirst' : 'daily';
      await emit(tx, {
        type: 'AnimalHealthChanged',
        aggregate: 'animal_batch',
        aggregateId: id,
        orgId: b.orgId,
        worldId: ctx.worldId,
        gameTick: ctx.tick,
        payload: {
          batchId: id,
          from: { healthBp: b.healthBp, productivityBp: b.productivityBp, status: b.status },
          to: { healthBp: res.healthBp, productivityBp: res.productivityBp, status },
          cause,
        },
      });
    }
    if (res.dead) this.log.warn(`batch ${id} died on game day ${ctx.gameDay}`);
  }

  /** Cost basis of feed consumed by the batch since the last day that produced whole units (read-only). */
  private async feedCostSinceLastOutput(tx: Tx, batchId: string, tick: bigint, tpd: number): Promise<bigint> {
    const [last] = await tx
      .select({ day: sql<string | null>`MAX(${animalProductionRecords.gameDay})::text` })
      .from(animalProductionRecords)
      .where(and(eq(animalProductionRecords.batchId, batchId), gt(animalProductionRecords.quantity, '0')));
    const fromTick = last?.day ? BigInt(last.day) * BigInt(tpd) + 1n : 0n;
    const r = await tx.execute<{ c: string }>(sql`
      SELECT COALESCE(-SUM(cost_delta), 0)::text AS c FROM inventory_movements
      WHERE source_type = 'animal_batch' AND source_id = ${batchId} AND reason = 'feed'
        AND game_tick BETWEEN ${fromTick.toString()}::bigint AND ${tick.toString()}::bigint`);
    const c = BigInt(r.rows[0]?.c ?? '0');
    return c > 0n ? c : 0n;
  }
}

/**
 * Stage 'animals.service_fee' (110), day end only: owner pays the host farm headCount × serviceFeeVsomPerDay
 * (workers, power, water, space — ECONOMY §6). Never overdraws: when cash is short the fee is not posted, stress
 * rises and the org gets a notification (marker key makes this idempotent per tick).
 */
@Injectable()
export class AnimalServiceFeeStage implements TickStage {
  readonly name = 'animals.service_fee';
  readonly order = 110;
  private readonly log = new Logger('AnimalServiceFeeStage');

  constructor(@Inject(CONFIG_API) private readonly config: ConfigApi, @Inject(LEDGER_API) private readonly ledger: LedgerApi) {}

  async run(dbs: DbService, ctx: TickContext): Promise<void> {
    if (!ctx.isDayEnd) return;
    const cfg = await this.config.get(ctx.worldId);
    for (const { id, breed } of await aliveBatches(dbs, ctx.worldId)) {
      const p = cfg.animals[breed];
      if (!p) continue;
      await dbs.tx(async (tx) => {
        const b = await lockBatch(tx, id);
        if (!b || b.status !== 'alive' || b.orgId === b.hostOrgId) return;
        const amount = vsom(p.serviceFeeVsomPerDay) * b.headCount;
        if (amount <= 0n) return;
        const key = `tick:${ctx.worldId}:${ctx.tick}:svc:${id}`;
        const marker = `svc-unpaid:${ctx.worldId}:${ctx.tick}:${id}`;

        const [paid] = await tx.select({ id: journalEntries.id }).from(journalEntries).where(eq(journalEntries.idempotencyKey, key));
        if (paid) return;
        const [flagged] = await tx
          .select({ id: notifications.id })
          .from(notifications)
          .where(and(eq(notifications.orgId, b.orgId), sql`${notifications.data}->>'key' = ${marker}`));
        if (flagged) return;

        const cash = await this.ledger.balance(tx, ctx.worldId, { orgId: b.orgId, code: 'cash' });
        if (cash >= amount) {
          try {
            await this.ledger.post(tx, {
              worldId: ctx.worldId,
              txType: 'service_fee',
              idempotencyKey: key,
              referenceType: 'animal_batch',
              referenceId: id,
              gameTick: ctx.tick,
              memo: `Ferma xizmat haqi, ${ctx.gameDay}-kun`,
              postings: [
                { account: { orgId: b.orgId, code: 'cash' }, amount: -amount },
                { account: { orgId: b.hostOrgId, code: 'cash' }, amount },
              ],
            });
            return;
          } catch (e) {
            if (e?.code !== 'insufficient_funds') throw e; // ledger rolled back its savepoint
          }
        }

        await tx
          .update(animalBatches)
          .set({ stressBp: Math.min(10000, b.stressBp + STRESS_UNPAID_FEE_BP), version: b.version + 1 })
          .where(eq(animalBatches.id, id));
        await tx.insert(notifications).values({
          orgId: b.orgId,
          kind: 'service_fee_unpaid',
          title: 'Ferma xizmat haqi to‘lanmadi',
          body: `Hisobingizda mablag‘ yetarli emas (${(amount / 100n).toString()} VSOM kerak). Hayvonlaringiz stressi oshdi — hisobni to‘ldiring.`,
          data: { key: marker, batchId: id, amount: amount.toString(), tick: ctx.tick.toString(), gameDay: ctx.gameDay.toString() },
        });
        this.log.debug(`service fee unpaid for batch ${id}`);
      });
    }
  }
}
