import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { DbService } from '../../common/db/db.service';
import { emit } from '../../common/events/outbox';
import { D, Decimal, qstr } from '../../common/money';
import type { TickContext, TickStage } from '../../common/sim/tick-stage';
import { animalBatches, animalBreeds, buildings, organizations, utilityConnections, utilityConsumption } from '../../db/schema';
import { dayPosition, tickAllocation } from '../animals/animal-model';
import { CONFIG_API, ConfigApi } from '../config/economy-config';

/**
 * Stage 'utilities' (order 30): records utility_consumption(connection, tick) for every water connection in the world.
 * requested = water needed this tick by alive animal batches in the building. MVP supply is unlimited unless the
 * config carries `utilities.waterCapacityLPerTick` (per connection); then a deficit marks the connection
 * `interrupted` and emits UtilitySupplyInterrupted. Water cost is part of the farm service fee (no billing here).
 */
@Injectable()
export class UtilitiesStage implements TickStage {
  readonly name = 'utilities';
  readonly order = 30;
  private readonly log = new Logger('UtilitiesStage');

  constructor(@Inject(CONFIG_API) private readonly config: ConfigApi) {}

  async run(dbs: DbService, ctx: TickContext): Promise<void> {
    const cfg = await this.config.get(ctx.worldId);
    const capRaw = (cfg.utilities as Record<string, unknown>).waterCapacityLPerTick;
    const capacity = capRaw !== undefined && capRaw !== null ? D(String(capRaw)) : null;

    const conns = await dbs.db
      .select({ id: utilityConnections.id, buildingId: utilityConnections.buildingId, status: utilityConnections.status, orgId: utilityConnections.orgId })
      .from(utilityConnections)
      .innerJoin(buildings, eq(buildings.id, utilityConnections.buildingId))
      .innerJoin(organizations, eq(organizations.id, buildings.orgId))
      .where(and(eq(organizations.worldId, ctx.worldId), eq(utilityConnections.utility, 'water')))
      .orderBy(utilityConnections.id);

    const pos = dayPosition(ctx.tick, ctx.ticksPerGameDay);
    for (const conn of conns) {
      await dbs.tx(async (tx) => {
        const [done] = await tx
          .select({ t: utilityConsumption.gameTick })
          .from(utilityConsumption)
          .where(and(eq(utilityConsumption.connectionId, conn.id), eq(utilityConsumption.gameTick, ctx.tick)));
        if (done) return;

        const batches = await tx
          .select({ headCount: animalBatches.headCount, breed: animalBreeds.code })
          .from(animalBatches)
          .innerJoin(animalBreeds, eq(animalBreeds.id, animalBatches.breedId))
          .where(and(eq(animalBatches.buildingId, conn.buildingId), inArray(animalBatches.status, ['alive'])));
        let requested = D(0);
        for (const b of batches) {
          const p = cfg.animals[b.breed];
          if (!p) continue;
          requested = requested.plus(tickAllocation(D(b.headCount.toString()).mul(p.waterLPerDay), pos, ctx.ticksPerGameDay));
        }
        const delivered = capacity ? Decimal.min(requested, capacity) : requested;
        const ins = await tx
          .insert(utilityConsumption)
          .values({ connectionId: conn.id, gameTick: ctx.tick, requested: qstr(requested), delivered: qstr(delivered) })
          .onConflictDoNothing()
          .returning({ t: utilityConsumption.gameTick });
        if (!ins.length) return;

        const status = delivered.lt(requested) ? 'interrupted' : 'active';
        if (status !== conn.status) {
          await tx.update(utilityConnections).set({ status }).where(eq(utilityConnections.id, conn.id));
          if (status === 'interrupted') {
            const deficitPct = requested.isZero() ? '0' : requested.minus(delivered).div(requested).mul(100).toDecimalPlaces(2).toString();
            await emit(tx, {
              type: 'UtilitySupplyInterrupted',
              aggregate: 'utility_connection',
              aggregateId: conn.id,
              orgId: conn.orgId,
              worldId: ctx.worldId,
              gameTick: ctx.tick,
              payload: { networkId: conn.id, buildingId: conn.buildingId, utility: 'water', deficitPct, requested, delivered },
            });
            this.log.warn(`water interrupted for building ${conn.buildingId} (deficit ${deficitPct}%)`);
          }
        }
      });
    }
  }
}
