import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import { economyConfigVersions, gameWorlds } from '../../db/schema';
import { ConfigApi, ECONOMY_CONFIG_V1, EconomyConfig } from './economy-config';
import { economyConfigSchema } from './economy-config.schema';

const CACHE_MS = 10_000;

@Injectable()
export class ConfigService implements ConfigApi {
  private readonly log = new Logger(ConfigService.name);
  private cache = new Map<string, { at: number; cfg: EconomyConfig; version: number | null }>();

  constructor(private readonly dbs: DbService) {}

  /** Active config of the world (latest active version), falling back to ECONOMY_CONFIG_V1. Cached 10 s. */
  async get(worldId: string): Promise<EconomyConfig> {
    return (await this.getWithVersion(worldId)).cfg;
  }

  async getWithVersion(worldId: string): Promise<{ cfg: EconomyConfig; version: number | null }> {
    const hit = this.cache.get(worldId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;
    const [row] = await this.dbs.db
      .select({ payload: economyConfigVersions.payload, version: economyConfigVersions.version })
      .from(economyConfigVersions)
      .where(and(eq(economyConfigVersions.worldId, worldId), eq(economyConfigVersions.status, 'active')))
      .orderBy(desc(economyConfigVersions.version))
      .limit(1);
    let entry: { at: number; cfg: EconomyConfig; version: number | null } = { at: Date.now(), cfg: ECONOMY_CONFIG_V1, version: null };
    if (row) {
      const parsed = economyConfigSchema.safeParse(row.payload);
      if (parsed.success) entry = { at: Date.now(), cfg: parsed.data, version: row.version };
      else this.log.error(`economy config v${row.version} for world ${worldId} is invalid; using ECONOMY_CONFIG_V1`);
    }
    this.cache.set(worldId, entry);
    return entry;
  }

  invalidate(worldId?: string): void {
    if (worldId) this.cache.delete(worldId);
    else this.cache.clear();
  }

  /** Validates payload, creates version n+1 as active, retires the previous active one(s). */
  async activate(
    worldId: string,
    payload: unknown,
    note: string | null,
    actorId: string | null,
    tx?: Tx,
  ): Promise<{ id: string; version: number }> {
    const parsed = economyConfigSchema.safeParse(payload);
    if (!parsed.success) throw Errors.validation({ issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const run = async (t: Tx) => {
      const [world] = await t.select({ id: gameWorlds.id }).from(gameWorlds).where(eq(gameWorlds.id, worldId)).for('update');
      if (!world) throw Errors.notFound('Dunyo');
      const [{ max }] = (
        await t.execute<{ max: number }>(
          sql`SELECT COALESCE(MAX(version), 0)::int AS max FROM economy_config_versions WHERE world_id = ${worldId}`,
        )
      ).rows;
      const [prev] = await t
        .select({ version: economyConfigVersions.version })
        .from(economyConfigVersions)
        .where(and(eq(economyConfigVersions.worldId, worldId), eq(economyConfigVersions.status, 'active')))
        .orderBy(desc(economyConfigVersions.version))
        .limit(1);
      await t
        .update(economyConfigVersions)
        .set({ status: 'retired' })
        .where(and(eq(economyConfigVersions.worldId, worldId), eq(economyConfigVersions.status, 'active')));
      const version = Number(max) + 1;
      const [row] = await t
        .insert(economyConfigVersions)
        .values({ worldId, version, payload: parsed.data, status: 'active', note, createdBy: actorId, activatedAt: new Date() })
        .returning({ id: economyConfigVersions.id });
      await emit(t, {
        type: 'EconomyConfigActivated',
        aggregate: 'economy_config',
        aggregateId: row.id,
        worldId,
        payload: { version, previousVersion: prev?.version ?? null, note, actorId },
      });
      return { id: row.id, version };
    };
    const res = tx ? await run(tx) : await this.dbs.tx(run);
    this.invalidate(worldId);
    return res;
  }
}
