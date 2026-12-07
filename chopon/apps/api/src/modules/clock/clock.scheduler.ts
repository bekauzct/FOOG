import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { SimulationService } from './simulation.service';

export const SIM_QUEUE = 'sim';

/**
 * Worker-process scheduler: one BullMQ repeatable job per world (scheduler id `tick:<worldId>`) every
 * realSecondsPerTick seconds. The job calls SimulationService.runTick, which itself skips when paused and
 * holds the per-world Redis lock, so overlapping jobs are harmless.
 *
 * Not started automatically: src/worker.ts calls `await scheduler.start()` (API process never schedules).
 */
@Injectable()
export class ClockScheduler implements OnModuleDestroy {
  private readonly log = new Logger('ClockScheduler');
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private connections: Redis[] = [];

  constructor(private readonly sim: SimulationService) {}

  private conn(): Redis {
    const c = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6380', { maxRetriesPerRequest: null });
    this.connections.push(c);
    return c;
  }

  async start(worldIds?: string[]): Promise<void> {
    if (this.queue) return;
    this.queue = new Queue(SIM_QUEUE, { connection: this.conn() });
    this.worker = new Worker(
      SIM_QUEUE,
      async (job) => {
        const res = await this.sim.runTick(job.data.worldId);
        return { status: res.status, tick: res.tick?.toString() ?? null };
      },
      { connection: this.conn(), concurrency: 4 },
    );
    this.worker.on('failed', (job, err) => this.log.error(`tick job ${job?.id} failed: ${err.message}`));
    await this.syncSchedules(worldIds);
  }

  /** (Re)creates the repeatable job of every world from its clock speed. Call after an admin speed change. */
  async syncSchedules(worldIds?: string[]): Promise<void> {
    if (!this.queue) return;
    const ids = worldIds ?? (await this.sim.worldIds());
    for (const worldId of ids) {
      const state = await this.sim.getState(worldId);
      await this.queue.upsertJobScheduler(
        `tick:${worldId}`,
        { every: state.realSecondsPerTick * 1000 },
        { name: 'tick', data: { worldId }, opts: { removeOnComplete: 100, removeOnFail: 500 } },
      );
      this.log.log(`world ${worldId}: tick every ${state.realSecondsPerTick}s`);
    }
  }

  async stop(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    for (const c of this.connections) await c.quit().catch(() => undefined);
    this.worker = null;
    this.queue = null;
    this.connections = [];
  }

  async onModuleDestroy() {
    await this.stop();
  }
}
