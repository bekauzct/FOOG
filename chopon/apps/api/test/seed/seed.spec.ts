import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../../src/common/db/db.service';
import { seedWorld } from '../../src/db/seed';
import { closeTestPool, resetDb, testPool } from '../helpers/db';

const TABLES = [
  'currencies', 'measurement_units', 'products', 'animal_breeds', 'roles', 'game_worlds', 'game_clock',
  'economy_config_versions', 'locations', 'organizations', 'businesses', 'buildings', 'warehouses', 'vehicles',
  'inventory_batches', 'ledger_accounts',
];

async function counts() {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = Number((await testPool().query(`SELECT count(*)::int AS c FROM ${t}`)).rows[0].c);
  return out;
}

describe('seedWorld', () => {
  const dbs = new DbService();
  beforeAll(resetDb);
  afterAll(async () => {
    await dbs.onModuleDestroy();
    await closeTestPool();
  });

  it('is idempotent and returns stable ids', async () => {
    const a = await seedWorld(dbs.db, 'main');
    const c1 = await counts();
    const b = await seedWorld(dbs.db, 'main');
    const c2 = await counts();
    expect(b).toEqual(a);
    expect(c2).toEqual(c1);
    expect(c1.organizations).toBe(7);
    expect(c1.warehouses).toBe(5);
    expect(c1.vehicles).toBe(2);
    expect(c1.products).toBe(5);
    expect(c1.inventory_batches).toBe(0); // no genesis in seed
    expect(c1.economy_config_versions).toBe(1);
  });

  it('second world reuses global reference data', async () => {
    const before = await counts();
    const w = await seedWorld(dbs.db, 'test');
    const after = await counts();
    expect(after.products).toBe(before.products);
    expect(after.organizations).toBe(before.organizations + 7);
    expect(w.worldId).toBeTruthy();
  });

  it('custody setup: farm warehouses belong to npc_farm; refrigerated vehicle exists', async () => {
    const s = await seedWorld(dbs.db, 'main');
    const p = testPool();
    const wh = await p.query(`SELECT id, org_id, storage_class FROM warehouses WHERE id = ANY($1)`, [[s.warehouses.farmFeed, s.warehouses.farmEggs]]);
    expect(wh.rows.every((r) => r.org_id === s.orgs.npcFarm)).toBe(true);
    expect(wh.rows.map((r) => r.storage_class).sort()).toEqual(['cold', 'dry']);
    const v = await p.query(`SELECT refrigerated FROM vehicles WHERE org_id = $1 ORDER BY refrigerated`, [s.orgs.npcLogistics]);
    expect(v.rows.map((r) => r.refrigerated)).toEqual([false, true]);
    const hh = await p.query(`SELECT capacity FROM buildings WHERE id = $1`, [s.buildings.henhouse]);
    expect(hh.rows[0].capacity).toBe(100000);
    const egg = await p.query(`SELECT shelf_life_ticks, perishable FROM products WHERE id = $1`, [s.products.egg]);
    expect(egg.rows[0]).toEqual({ shelf_life_ticks: 720, perishable: true });
  });
});
