import { createHash } from 'crypto';
import type { TickContext } from '../../common/sim/tick-stage';

/** Deterministic pseudo-random in [0,1) from (worldId, tick, entityId): first 48 bits of sha256. */
export function tickSeed(worldId: string, tick: bigint, entityId: string): number {
  const h = createHash('sha256').update(`${worldId}:${tick.toString()}:${entityId}`).digest();
  return h.readUIntBE(0, 6) / 2 ** 48;
}

export function buildTickContext(worldId: string, tick: bigint, ticksPerGameDay: number): TickContext {
  const tpd = BigInt(ticksPerGameDay);
  return {
    worldId,
    tick,
    ticksPerGameDay,
    gameDay: tick / tpd,
    isDayEnd: tick > 0n && tick % tpd === 0n,
    seed: (entityId: string) => tickSeed(worldId, tick, entityId),
  };
}

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export function seasonOf(gameDay: bigint, gameDaysPerSeason: number): Season {
  const idx = Number((gameDay / BigInt(Math.max(1, gameDaysPerSeason))) % 4n);
  return SEASONS[idx];
}
