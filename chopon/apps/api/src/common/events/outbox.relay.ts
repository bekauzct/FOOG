import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import Redis from 'ioredis';
import { DbService } from '../db/db.service';

/**
 * Publishes unpublished outbox rows to Redis pub/sub channel `chopon:events` (at-least-once),
 * then marks them published. FOR UPDATE SKIP LOCKED lets several workers run safely.
 */
@Injectable()
export class OutboxRelay implements OnModuleDestroy {
  private readonly log = new Logger('OutboxRelay');
  private timer: NodeJS.Timeout | null = null;
  private redis: Redis | null = null;

  constructor(private readonly db: DbService) {}

  start(intervalMs = 1000) {
    this.redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6380');
    this.timer = setInterval(() => this.flush().catch((e) => this.log.error(e.message)), intervalMs);
  }

  async flush(batch = 200): Promise<number> {
    return this.db.tx(async (tx) => {
      const res = await tx.execute(sql`
        SELECT id, event_type, aggregate, aggregate_id, org_id, world_id, payload, game_tick, created_at
        FROM outbox_events WHERE published_at IS NULL ORDER BY created_at LIMIT ${batch} FOR UPDATE SKIP LOCKED`);
      const rows = res.rows as any[];
      for (const r of rows) {
        await this.redis?.publish('chopon:events', JSON.stringify({
          eventId: r.id, eventType: r.event_type, aggregate: r.aggregate, aggregateId: r.aggregate_id,
          organizationId: r.org_id, worldId: r.world_id, gameTick: r.game_tick, occurredAt: r.created_at, payload: r.payload,
        }));
      }
      if (rows.length) {
        const ids = rows.map((r) => r.id);
        await tx.execute(sql`UPDATE outbox_events SET published_at = now() WHERE id = ANY(${ids}::uuid[])`);
      }
      return rows.length;
    });
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.redis?.quit().catch(() => undefined);
  }
}
