import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '../../common/db/tx';
import { D, Decimal } from '../../common/money';
import { utilityConnections, utilityConsumption } from '../../db/schema';

/**
 * Share of the requested water actually delivered to a building in a tick (0..1).
 * No water connection / no consumption row → 1 (MVP: NPC water supply is unlimited and its cost is part of the
 * farm's service fee, ECONOMY §6).
 */
export async function waterSupplyRatio(tx: Tx, buildingId: string, tick: bigint): Promise<Decimal> {
  const rows = await tx
    .select({ requested: utilityConsumption.requested, delivered: utilityConsumption.delivered })
    .from(utilityConsumption)
    .innerJoin(utilityConnections, eq(utilityConnections.id, utilityConsumption.connectionId))
    .where(and(eq(utilityConnections.buildingId, buildingId), eq(utilityConnections.utility, 'water'), eq(utilityConsumption.gameTick, tick)));
  if (!rows.length) return D(1);
  const req = D(rows[0].requested);
  if (req.lte(0)) return D(1);
  return Decimal.min(1, D(rows[0].delivered).div(req));
}

/** True when the building's water delivery was short in any tick of [fromTick, toTick]. */
export async function waterInterruptedBetween(tx: Tx, buildingId: string, fromTick: bigint, toTick: bigint): Promise<boolean> {
  const r = await tx.execute<{ n: number }>(sql`
    SELECT COUNT(*)::int AS n FROM utility_consumption c JOIN utility_connections u ON u.id = c.connection_id
    WHERE u.building_id = ${buildingId} AND u.utility = 'water' AND c.delivered < c.requested
      AND c.game_tick BETWEEN ${fromTick.toString()}::bigint AND ${toTick.toString()}::bigint`);
  return (r.rows[0]?.n ?? 0) > 0;
}
