import { Injectable } from '@nestjs/common';
import type { DbService } from '../../common/db/db.service';
import type { TickContext, TickStage } from '../../common/sim/tick-stage';
import { MarketNpcService } from './market-npc.service';

/** 'market.npc' (order 120, day end): NPC grocery buy order + feed mill sell order refresh. */
@Injectable()
export class MarketNpcStage implements TickStage {
  readonly name = 'market.npc';
  readonly order = 120;
  constructor(private readonly npc: MarketNpcService) {}

  async run(_db: DbService, ctx: TickContext): Promise<void> {
    if (!ctx.isDayEnd) return;
    await this.npc.runDaily(ctx.worldId, ctx.gameDay);
  }
}

/**
 * 'market.stats' (order 120, day end): upserts daily OHLC into market_prices for the game day that just ended
 * (trades with gameTick in [(gameDay-1)·T, gameDay·T)). Idempotent (upsert recomputes from trades).
 */
@Injectable()
export class MarketStatsStage implements TickStage {
  readonly name = 'market.stats';
  readonly order = 120;

  async run(db: DbService, ctx: TickContext): Promise<void> {
    if (!ctx.isDayEnd || ctx.gameDay < 1n) return;
    await upsertDailyPrices(db, ctx.worldId, ctx.gameDay - 1n, BigInt(ctx.ticksPerGameDay));
  }
}

export async function upsertDailyPrices(db: DbService, worldId: string, day: bigint, ticksPerGameDay: bigint): Promise<void> {
  const from = day * ticksPerGameDay;
  const to = from + ticksPerGameDay;
  await db.pool.query(
    `INSERT INTO market_prices (world_id, product_id, game_day, open, high, low, close, volume)
     SELECT world_id, product_id, $2::bigint,
       (array_agg(price ORDER BY created_at, id))[1],
       MAX(price), MIN(price),
       (array_agg(price ORDER BY created_at DESC, id DESC))[1],
       SUM(quantity)
     FROM market_trades
     WHERE world_id = $1 AND game_tick >= $3::bigint AND game_tick < $4::bigint
     GROUP BY world_id, product_id
     ON CONFLICT (world_id, product_id, game_day) DO UPDATE SET
       open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close, volume = EXCLUDED.volume`,
    [worldId, day.toString(), from.toString(), to.toString()],
  );
}
