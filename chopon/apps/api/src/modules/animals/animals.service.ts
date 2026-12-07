import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';
import { Errors } from '../../common/errors';
import { mulPrice, D, vsom } from '../../common/money';
import { animalBatches, animalBreeds, animalProductionRecords, feedingRecords } from '../../db/schema';
import { CONFIG_API, ConfigApi } from '../config/economy-config';

type Row = typeof animalBatches.$inferSelect & { breed: string };

export interface BatchView {
  id: string;
  breed: string;
  headCount: string;
  status: string;
  hostOrgId: string;
  buildingId: string;
  feedWarehouseId: string;
  outputWarehouseId: string;
  ageDays: string;
  healthBp: number;
  hungerBp: number;
  thirstBp: number;
  stressBp: number;
  productivityBp: number;
  productAccum: string;
  dayFeedGiven: string;
  dayWaterGiven: string;
  autoFeed: boolean;
  purchaseCost: string;
  marketValue: string;
  feedKgPerDay: string | null;
  version: number;
}

@Injectable()
export class AnimalsService {
  constructor(private readonly dbService: DbService, @Inject(CONFIG_API) private readonly config: ConfigApi) {}

  private select() {
    return this.dbService.db
      .select({ b: animalBatches, breed: animalBreeds.code })
      .from(animalBatches)
      .innerJoin(animalBreeds, eq(animalBreeds.id, animalBatches.breedId));
  }

  async listForOrg(orgId: string): Promise<Row[]> {
    const rows = await this.select().where(eq(animalBatches.orgId, orgId)).orderBy(animalBatches.createdAt);
    return rows.map((r) => ({ ...r.b, breed: r.breed }));
  }

  async getForOrg(orgId: string, id: string): Promise<Row> {
    const [r] = await this.select().where(and(eq(animalBatches.id, id), eq(animalBatches.orgId, orgId)));
    if (!r) throw Errors.notFound('Hayvonlar partiyasi');
    return { ...r.b, breed: r.breed };
  }

  async view(worldId: string, r: Row, ticksPerDay = 24): Promise<BatchView> {
    const cfg = await this.config.get(worldId);
    const p = cfg.animals[r.breed];
    const unit = cfg.products[p?.productSku ?? r.breed]?.npcBasePriceVsom ?? p?.priceVsom ?? 0;
    const alive = r.status === 'alive';
    return {
      id: r.id,
      breed: r.breed,
      headCount: r.headCount.toString(),
      status: r.status,
      hostOrgId: r.hostOrgId,
      buildingId: r.buildingId,
      feedWarehouseId: r.feedWarehouseId,
      outputWarehouseId: r.outputWarehouseId,
      ageDays: (r.ageTicks / BigInt(ticksPerDay)).toString(),
      healthBp: r.healthBp,
      hungerBp: r.hungerBp,
      thirstBp: r.thirstBp,
      stressBp: r.stressBp,
      productivityBp: r.productivityBp,
      productAccum: r.productAccum,
      dayFeedGiven: r.dayFeedGiven,
      dayWaterGiven: r.dayWaterGiven,
      autoFeed: r.autoFeed,
      purchaseCost: r.purchaseCost.toString(),
      marketValue: alive ? mulPrice(vsom(unit), D(r.headCount.toString())).toString() : '0',
      feedKgPerDay: p ? D(p.feedKgPerDay).mul(r.headCount.toString()).toString() : null,
      version: r.version,
    };
  }

  async history(batchId: string) {
    const production = await this.dbService.db
      .select()
      .from(animalProductionRecords)
      .where(eq(animalProductionRecords.batchId, batchId))
      .orderBy(desc(animalProductionRecords.gameDay))
      .limit(30);
    const feeding = await this.dbService.db
      .select()
      .from(feedingRecords)
      .where(eq(feedingRecords.batchId, batchId))
      .orderBy(desc(feedingRecords.gameTick))
      .limit(48);
    return {
      production: production.map((p) => ({ gameDay: p.gameDay.toString(), quantity: p.quantity, productId: p.productId })),
      feeding: feeding.map((f) => ({ gameTick: f.gameTick.toString(), feedKg: f.feedKg, waterL: f.waterL })),
    };
  }

  async setFeedingPolicy(orgId: string, id: string, autoFeed: boolean): Promise<Row> {
    return this.dbService.tx(async (tx) => {
      const [b] = await tx
        .select()
        .from(animalBatches)
        .where(and(eq(animalBatches.id, id), eq(animalBatches.orgId, orgId)))
        .for('update');
      if (!b) throw Errors.notFound('Hayvonlar partiyasi');
      if (b.status !== 'alive') throw Errors.invalidState({ status: b.status });
      const [u] = await tx.update(animalBatches).set({ autoFeed, version: b.version + 1 }).where(eq(animalBatches.id, id)).returning();
      const [br] = await tx.select({ code: animalBreeds.code }).from(animalBreeds).where(eq(animalBreeds.id, u.breedId));
      return { ...u, breed: br.code };
    });
  }
}
