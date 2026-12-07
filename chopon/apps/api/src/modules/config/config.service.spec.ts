import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DbService } from '../../common/db/db.service';
import { AppError } from '../../common/errors';
import { gameWorlds } from '../../db/schema';
import { seedWorld } from '../../db/seed';
import { closeTestPool, resetDb, testPool } from '../../../test/helpers/db';
import { ConfigService } from './config.service';
import { ECONOMY_CONFIG_V1 } from './economy-config';

const dbs = new DbService();

describe('ConfigService', () => {
  let svc: ConfigService;
  beforeEach(async () => {
    await resetDb();
    svc = new ConfigService(dbs);
  });
  afterAll(async () => {
    await dbs.onModuleDestroy();
    await closeTestPool();
  });

  it('falls back to ECONOMY_CONFIG_V1 when the world has no active version', async () => {
    const [w] = await dbs.db.insert(gameWorlds).values({ code: 'bare', name: 'bare' }).returning();
    expect(await svc.get(w.id)).toEqual(ECONOMY_CONFIG_V1);
    expect(await svc.get(randomUUID())).toEqual(ECONOMY_CONFIG_V1);
  });

  it('reads the seeded v1, activates v2 (retiring v1), emits event, invalidates cache', async () => {
    const s = await seedWorld(dbs.db, 'main');
    expect((await svc.getWithVersion(s.worldId)).version).toBe(1);

    const next = structuredClone(ECONOMY_CONFIG_V1);
    next.market.feeBp = 300;
    const actor = randomUUID();
    const r = await svc.activate(s.worldId, next, 'fee up', actor);
    expect(r.version).toBe(2);
    const cfg = await svc.getWithVersion(s.worldId);
    expect(cfg.version).toBe(2);
    expect(cfg.cfg.market.feeBp).toBe(300);

    const rows = await testPool().query(`SELECT version, status, created_by FROM economy_config_versions WHERE world_id = $1 ORDER BY version`, [s.worldId]);
    expect(rows.rows).toEqual([
      { version: 1, status: 'retired', created_by: null },
      { version: 2, status: 'active', created_by: actor },
    ]);
    const ev = await testPool().query(`SELECT payload FROM outbox_events WHERE event_type = 'EconomyConfigActivated'`);
    expect(ev.rows[0].payload).toMatchObject({ version: 2, previousVersion: 1, note: 'fee up' });
  });

  it('caches for 10 s until invalidate()', async () => {
    const s = await seedWorld(dbs.db, 'main');
    await svc.get(s.worldId);
    const next = structuredClone(ECONOMY_CONFIG_V1);
    next.starter.bonusVsom = 1;
    await testPool().query(`UPDATE economy_config_versions SET payload = $2 WHERE world_id = $1`, [s.worldId, JSON.stringify(next)]);
    expect((await svc.get(s.worldId)).starter.bonusVsom).toBe(5000);
    svc.invalidate(s.worldId);
    expect((await svc.get(s.worldId)).starter.bonusVsom).toBe(1);
  });

  it('rejects an invalid payload with 400 and changes nothing', async () => {
    const s = await seedWorld(dbs.db, 'main');
    const bad = { ...structuredClone(ECONOMY_CONFIG_V1), market: { feeBp: -1, priceBandBp: 2500 } };
    await expect(svc.activate(s.worldId, bad, null, null)).rejects.toBeInstanceOf(AppError);
    await expect(svc.activate(s.worldId, { ...ECONOMY_CONFIG_V1, extra: 1 }, null, null)).rejects.toMatchObject({ code: 'validation_failed' });
    const n = await testPool().query(`SELECT count(*)::int c FROM economy_config_versions`);
    expect(n.rows[0].c).toBe(1);
  });
});
