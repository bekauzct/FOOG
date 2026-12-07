import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { emit } from '../../common/events/outbox';
import { TICK_STAGE_REGISTRY, TickStageRegistryApi } from '../../common/sim/tick-stage';
import { gameClock, simulationTicks } from '../../db/schema';
import { CONFIG_API, ConfigApi } from '../config/economy-config';
import { buildTickContext, seasonOf } from './tick-math';

export type TickRunStatus = 'completed' | 'paused' | 'locked' | 'skipped';
export interface TickRunResult {
  status: TickRunStatus;
  tick?: bigint;
  recovered?: boolean;
}

export interface ClockState {
  worldId: string;
  currentTick: bigint;
  gameDay: bigint;
  ticksPerGameDay: number;
  realSecondsPerTick: number;
  paused: boolean;
  season: string;
}

const LOCK_TTL_MS = 10 * 60 * 1000;
const RELEASE_LUA = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

/**
 * Runs simulation ticks (ARCHITECTURE §2.4):
 *  - Redis lock `lock:tick:<worldId>` (SET NX PX) so only one runner per world;
 *  - simulation_ticks(world, tick) PK — the clock increment and the tick row are inserted in one tx;
 *  - a tick left `running`/`failed` (crash) is re-run first (stages are idempotent);
 *  - stages run in registry order; any error marks the tick failed and is rethrown.
 */
@Injectable()
export class SimulationService implements OnModuleDestroy {
  private readonly log = new Logger('SimulationService');
  private redisClient: Redis | null = null;

  constructor(
    private readonly dbService: DbService,
    @Inject(TICK_STAGE_REGISTRY) private readonly registry: TickStageRegistryApi,
    @Inject(CONFIG_API) private readonly config: ConfigApi,
  ) {}

  private get redis(): Redis {
    if (!this.redisClient) {
      this.redisClient = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6380', { maxRetriesPerRequest: 2, lazyConnect: false });
      this.redisClient.on('error', (e) => this.log.warn(`redis: ${e.message}`));
    }
    return this.redisClient;
  }

  async onModuleDestroy() {
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => undefined);
      this.redisClient = null;
    }
  }

  /** Runs the next tick (or recovers an unfinished one). `force` runs even when the clock is paused (admin manual tick). */
  async runTick(worldId: string, opts: { force?: boolean } = {}): Promise<TickRunResult> {
    const key = `lock:tick:${worldId}`;
    const token = randomUUID();
    const ok = await this.redis.set(key, token, 'PX', LOCK_TTL_MS, 'NX');
    if (ok !== 'OK') return { status: 'locked' };
    try {
      return await this.runTickLocked(worldId, opts.force ?? false);
    } finally {
      await this.redis.eval(RELEASE_LUA, 1, key, token).catch((e) => this.log.warn(`lock release failed: ${e.message}`));
    }
  }

  /** Runs n ticks sequentially (tests / admin). Stops on a non-completed result. */
  async advance(worldId: string, n: number, opts: { force?: boolean } = { force: true }): Promise<TickRunResult[]> {
    const out: TickRunResult[] = [];
    for (let i = 0; i < n; i++) {
      const r = await this.runTick(worldId, opts);
      out.push(r);
      if (r.status !== 'completed') break;
    }
    return out;
  }

  /**
   * Re-executes the stages of an already started tick (recovery / idempotency checks). Does not move the clock.
   * Safe because every stage is idempotent per (worldId, tick).
   */
  async rerunTick(worldId: string, tick: bigint): Promise<void> {
    const [row] = await this.dbService.db
      .select()
      .from(simulationTicks)
      .where(and(eq(simulationTicks.worldId, worldId), eq(simulationTicks.tickNo, tick)));
    if (!row) throw new Error(`tick ${tick} of world ${worldId} was never started`);
    await this.executeStages(worldId, tick);
  }

  async getState(worldId: string): Promise<ClockState> {
    const clock = await this.ensureClock(this.dbService.db as unknown as Tx, worldId);
    const cfg = await this.config.get(worldId);
    const gameDay = clock.currentTick / BigInt(clock.ticksPerGameDay);
    return {
      worldId,
      currentTick: clock.currentTick,
      gameDay,
      ticksPerGameDay: clock.ticksPerGameDay,
      realSecondsPerTick: clock.realSecondsPerTick,
      paused: clock.paused,
      season: seasonOf(gameDay, cfg.clock.gameDaysPerSeason),
    };
  }

  async setPaused(worldId: string, paused: boolean): Promise<ClockState> {
    await this.ensureClock(this.dbService.db as unknown as Tx, worldId);
    await this.dbService.db.update(gameClock).set({ paused }).where(eq(gameClock.worldId, worldId));
    return this.getState(worldId);
  }

  // ───────────────────────── internals ─────────────────────────

  private async runTickLocked(worldId: string, force: boolean): Promise<TickRunResult> {
    const db = this.dbService.db;
    const clock = await this.ensureClock(db as unknown as Tx, worldId);
    if (clock.paused && !force) return { status: 'paused' };

    // Crash recovery: an unfinished tick is re-run before moving the clock.
    const [unfinished] = await db
      .select({ tickNo: simulationTicks.tickNo })
      .from(simulationTicks)
      .where(and(eq(simulationTicks.worldId, worldId), ne(simulationTicks.status, 'completed')))
      .orderBy(asc(simulationTicks.tickNo))
      .limit(1);
    if (unfinished) {
      await db
        .update(simulationTicks)
        .set({ status: 'running', error: null })
        .where(and(eq(simulationTicks.worldId, worldId), eq(simulationTicks.tickNo, unfinished.tickNo)));
      this.log.warn(`recovering tick ${unfinished.tickNo} of world ${worldId}`);
      await this.executeStages(worldId, unfinished.tickNo);
      return { status: 'completed', tick: unfinished.tickNo, recovered: true };
    }

    const started = await this.dbService.tx(async (tx) => {
      const [c] = await tx.select().from(gameClock).where(eq(gameClock.worldId, worldId)).for('update');
      const next = c.currentTick + 1n;
      const ins = await tx
        .insert(simulationTicks)
        .values({ worldId, tickNo: next, status: 'running' })
        .onConflictDoNothing()
        .returning({ tickNo: simulationTicks.tickNo });
      if (ins.length === 0) {
        const [ex] = await tx
          .select({ status: simulationTicks.status })
          .from(simulationTicks)
          .where(and(eq(simulationTicks.worldId, worldId), eq(simulationTicks.tickNo, next)));
        if (ex?.status === 'completed') {
          // Clock lagged behind a completed tick (should not happen) — catch it up and skip.
          await tx.update(gameClock).set({ currentTick: next }).where(eq(gameClock.worldId, worldId));
          return { tick: next, skip: true };
        }
      }
      await tx.update(gameClock).set({ currentTick: next }).where(eq(gameClock.worldId, worldId));
      return { tick: next, skip: false };
    });
    if (started.skip) return { status: 'skipped', tick: started.tick };

    await this.executeStages(worldId, started.tick);
    return { status: 'completed', tick: started.tick };
  }

  private async executeStages(worldId: string, tick: bigint): Promise<void> {
    const [clock] = await this.dbService.db.select().from(gameClock).where(eq(gameClock.worldId, worldId));
    const ctx = buildTickContext(worldId, tick, clock.ticksPerGameDay);
    for (const stage of this.registry.list()) {
      try {
        await stage.run(this.dbService, ctx);
      } catch (e) {
        const msg = `${stage.name}: ${e?.message ?? String(e)}`;
        this.log.error(`tick ${tick} world ${worldId} failed at ${msg}`, e?.stack);
        await this.dbService.db
          .update(simulationTicks)
          .set({ status: 'failed', error: msg.slice(0, 2000), finishedAt: new Date() })
          .where(and(eq(simulationTicks.worldId, worldId), eq(simulationTicks.tickNo, tick)));
        throw e;
      }
    }
    await this.dbService.tx(async (tx) => {
      const done = await tx
        .update(simulationTicks)
        .set({ status: 'completed', error: null, finishedAt: new Date() })
        .where(and(eq(simulationTicks.worldId, worldId), eq(simulationTicks.tickNo, tick), ne(simulationTicks.status, 'completed')))
        .returning({ tickNo: simulationTicks.tickNo });
      if (done.length) {
        await emit(tx, {
          type: 'TickCompleted',
          aggregate: 'game_world',
          aggregateId: worldId,
          worldId,
          gameTick: tick,
          payload: { tick, gameDay: ctx.gameDay, isDayEnd: ctx.isDayEnd, stages: this.registry.list().map((s) => s.name) },
        });
      }
    });
  }

  /** Returns the clock row, creating it from config if the world has none yet. */
  private async ensureClock(tx: Tx, worldId: string) {
    const [c] = await tx.select().from(gameClock).where(eq(gameClock.worldId, worldId));
    if (c) return c;
    const cfg = await this.config.get(worldId);
    await tx
      .insert(gameClock)
      .values({ worldId, ticksPerGameDay: cfg.clock.ticksPerGameDay, realSecondsPerTick: cfg.clock.realSecondsPerTick })
      .onConflictDoNothing();
    const [created] = await tx.select().from(gameClock).where(eq(gameClock.worldId, worldId));
    return created;
  }

  /** All world ids (for the scheduler). */
  async worldIds(): Promise<string[]> {
    const r = await this.dbService.db.execute<{ id: string }>(sql`SELECT id FROM game_worlds ORDER BY code`);
    return r.rows.map((x) => x.id);
  }
}
