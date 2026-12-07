/**
 * Integration: starter kit → simulation ticks (clock, utilities, animals) → idempotency & reconciliation.
 * Real Postgres (TEST_DATABASE_URL) + Redis; real Ledger/Inventory/Catalog/Config modules and real guards.
 */
import '../../common/http/bigint-json';
import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestUser, TestUser } from '../../../test/helpers/auth';
import { closeTestPool, resetDb } from '../../../test/helpers/db';
import { DbModule, DbService } from '../../common/db/db.service';
import { AllExceptionsFilter } from '../../common/http/all-exceptions.filter';
import { D } from '../../common/money';
import { seedWorld, SeedResult } from '../../db/seed';
import { animalBatches, gameClock, notifications, simulationTicks, utilityConnections, utilityConsumption } from '../../db/schema';
import { AnimalsModule } from '../animals/animals.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CatalogService } from '../catalog/catalog.service';
import { ConfigService } from '../config/config.service';
import { ClockModule } from '../clock/clock.module';
import { SimulationService } from '../clock/simulation.service';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { ConfigModule } from '../config/config.module';
import { InventoryModule } from '../inventory/inventory.module';
import { IdempotencyInterceptor } from '../ledger/idempotency.interceptor';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';
import { LedgerModule } from '../ledger/ledger.module';
import { ReconciliationService } from '../ledger/reconciliation.service';
import { UtilitiesModule } from '../utilities/utilities.module';
import { UtilitiesStage } from '../utilities/utilities.stage';
import { ECONOMY_CONFIG_V1 } from '../config/economy-config';
import { buildTickContext } from '../clock/tick-math';
import { InvestmentModule } from './investment.module';

let app: INestApplication;
let dbs: DbService;
let sim: SimulationService;
let ledger: LedgerApi;
let seed: SeedResult;
let user: TestUser;

const VSOM = 100n;

beforeAll(async () => {
  const mod = await Test.createTestingModule({
    imports: [DbModule, ConfigModule, LedgerModule, InventoryModule, CatalogModule, ClockModule, UtilitiesModule, AnimalsModule, InvestmentModule],
    providers: [{ provide: APP_INTERCEPTOR, useExisting: IdempotencyInterceptor }],
  }).compile();
  app = mod.createNestApplication();
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  dbs = app.get(DbService);
  sim = app.get(SimulationService);
  ledger = app.get(LEDGER_API);
});

afterAll(async () => {
  await app?.close();
  await closeTestPool();
});

beforeEach(async () => {
  await resetDb();
  app.get(CatalogService).invalidate(); // ids change on reseed
  app.get(ConfigService).invalidate();
  seed = await seedWorld(dbs.db, 'main');
  user = await createTestUser(dbs, { worldCode: 'main' });
});

const http = () => request(app.getHttpServer());
const claim = (key = `kit-${Math.random()}`, u: TestUser = user) =>
  http().post('/investments/starter-kit').set('Authorization', `Bearer ${u.accessToken}`).set('X-Org-Id', u.orgId).set('Idempotency-Key', key).send({});

const cash = (orgId: string) => dbs.db.transaction((tx) => ledger.balance(tx as any, seed.worldId, { orgId, code: 'cash' }));

async function scalar(q: ReturnType<typeof sql>): Promise<string> {
  const r = await dbs.db.execute<{ v: string }>(q);
  return String(r.rows[0]?.v ?? '0');
}
const feedOf = (orgId: string) =>
  scalar(sql`SELECT COALESCE(SUM(quantity),0)::text AS v FROM inventory_batches WHERE org_id=${orgId} AND warehouse_id=${seed.warehouses.farmFeed} AND product_id=${seed.products.layerFeed}`);
const eggsOf = (orgId: string) =>
  scalar(sql`SELECT COALESCE(SUM(quantity),0)::text AS v FROM inventory_batches WHERE org_id=${orgId} AND warehouse_id=${seed.warehouses.farmEggs} AND product_id=${seed.products.egg}`);
const batchOf = async (orgId: string) => (await dbs.db.select().from(animalBatches).where(eq(animalBatches.orgId, orgId)))[0];

async function snapshot() {
  const r = await dbs.db.execute<Record<string, string>>(sql`SELECT
    (SELECT COUNT(*) FROM journal_entries)::text AS je,
    (SELECT COUNT(*) FROM ledger_postings)::text AS lp,
    (SELECT COALESCE(SUM(balance),0) FROM ledger_accounts)::text AS bal,
    (SELECT COUNT(*) FROM inventory_movements)::text AS mv,
    (SELECT COALESCE(SUM(quantity),0) FROM inventory_batches)::text AS qty,
    (SELECT COUNT(*) FROM feeding_records)::text AS fr,
    (SELECT COUNT(*) FROM animal_production_records)::text AS pr,
    (SELECT COUNT(*) FROM notifications)::text AS nt,
    (SELECT COUNT(*) FROM utility_consumption)::text AS uc,
    (SELECT string_agg(health_bp||':'||stress_bp||':'||productivity_bp||':'||product_accum||':'||age_ticks, ',') FROM animal_batches)::text AS st`);
  return r.rows[0];
}

async function inventoryReconciles(): Promise<{ id: string; quantity: string; mq: string; cost: string; mc: string }[]> {
  const r = await dbs.db.execute<{ id: string; quantity: string; mq: string; cost: string; mc: string }>(sql`
    SELECT b.id, b.quantity::text, COALESCE(SUM(m.delta),0)::text AS mq, b.cost_basis::text AS cost, COALESCE(SUM(m.cost_delta),0)::text AS mc
    FROM inventory_batches b LEFT JOIN inventory_movements m ON m.batch_id = b.id
    GROUP BY b.id HAVING b.quantity <> COALESCE(SUM(m.delta),0) OR b.cost_basis <> COALESCE(SUM(m.cost_delta),0)`);
  return r.rows;
}

describe('registry', () => {
  it('stages registered in order', () => {
    expect(app.get(TickStageRegistry).list().map((s) => `${s.order}:${s.name}`)).toEqual([
      '30:utilities',
      '40:animals.consumption',
      '50:animals.productivity',
      '110:animals.service_fee',
    ]);
  });
});

describe('starter kit', () => {
  it('5 000 VSOM: bonus, hen, 0.36 kg feed; cash 0; once per user', async () => {
    const r = await claim('k1');
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ bonus: '500000', henPrice: '365000', feedQuantity: '0.3600', feedPrice: '135000', total: '500000', cash: '0' });

    expect(await cash(user.orgId)).toBe(0n);
    expect(await cash(seed.orgs.npcHatchery)).toBe(3650n * VSOM);
    expect(await cash(seed.orgs.npcFeedMill)).toBe(1350n * VSOM);
    const b = await batchOf(user.orgId);
    expect(b).toMatchObject({ headCount: 1n, hostOrgId: seed.orgs.npcFarm, buildingId: seed.buildings.henhouse, status: 'alive', purchaseCost: 365000n });
    expect(D(await feedOf(user.orgId)).toString()).toBe('0.36');
    // NPC stock is net zero after genesis + trade_out
    expect(D(await scalar(sql`SELECT COALESCE(SUM(quantity),0)::text AS v FROM inventory_batches WHERE org_id IN (${seed.orgs.npcHatchery}, ${seed.orgs.npcFeedMill})`)).toNumber()).toBe(0);

    // replay with same key → same body; new key → 409
    const replay = await claim('k1');
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(r.body);
    const again = await claim('k2');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('starter_kit_already_claimed');
    expect(await cash(user.orgId)).toBe(0n);
    expect((await dbs.db.select().from(animalBatches)).length).toBe(1);

    const port = await http().get('/investments/portfolio').set('Authorization', `Bearer ${user.accessToken}`).set('X-Org-Id', user.orgId);
    expect(port.status).toBe(200);
    expect(port.body).toMatchObject({ cash: '0', assetsValue: '365000', inventoryValue: '135000', capitalIn: '500000', pnl: '0' });
    expect(port.body.assets[0]).toMatchObject({ breed: 'layer_hen', headCount: '1', marketValue: '365000', productivityBp: 10000 });
  });

  it('concurrent claims by the same user → exactly one kit', async () => {
    const rs = await Promise.all([claim('c1'), claim('c2'), claim('c3')]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await dbs.db.select().from(animalBatches)).length).toBe(1);
    expect(await cash(user.orgId)).toBe(0n);
  });
});

describe('simulation', () => {
  it('72 ticks: feed fully consumed, 2 eggs, fee unpaid → notifications, idempotent re-runs, reconciles', async () => {
    expect((await claim()).status).toBe(201);
    const res = await sim.advance(seed.worldId, 72);
    expect(res.every((r) => r.status === 'completed')).toBe(true);
    expect(res.at(-1)!.tick).toBe(72n);

    const b = await batchOf(user.orgId);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM feeding_records WHERE batch_id=${b.id}`)).toBe('72');
    expect(D(await scalar(sql`SELECT SUM(feed_kg)::text AS v FROM feeding_records WHERE batch_id=${b.id}`)).toString()).toBe('0.36');
    expect(D(await scalar(sql`SELECT SUM(water_l)::text AS v FROM feeding_records WHERE batch_id=${b.id}`)).toString()).toBe('0.75');
    expect(D(await feedOf(user.orgId)).toNumber()).toBe(0);

    // day1 100% → 0.8 (carry); fee unpaid → stress 1000; day2 stress 500 → 97.5% → 1.58 → 1 egg; day3 stress 1000 → 95% → 1.34 → 1 egg
    expect(D(await eggsOf(user.orgId)).toString()).toBe('2');
    expect(b).toMatchObject({ productivityBp: 9500, stressBp: 2000, healthBp: 10000, hungerBp: 0, status: 'alive' });
    expect(D(b.productAccum).toString()).toBe('0.34');
    const prod = await dbs.db.execute<{ game_day: string; quantity: string }>(
      sql`SELECT game_day::text, quantity::text FROM animal_production_records WHERE batch_id=${b.id} ORDER BY game_day`);
    expect(prod.rows.map((x) => [x.game_day, D(x.quantity).toString()])).toEqual([['1', '0'], ['2', '1'], ['3', '1']]);
    // egg cost basis = all feed consumed (1 350 VSOM)
    expect(await scalar(sql`SELECT SUM(cost_basis)::text AS v FROM inventory_batches WHERE org_id=${user.orgId} AND product_id=${seed.products.egg}`)).toBe('135000');

    // service fee: cash 0 → never negative, one notification per day
    expect(await cash(user.orgId)).toBe(0n);
    expect(await cash(seed.orgs.npcFarm)).toBe(0n);
    const notes = await dbs.db.select().from(notifications).where(eq(notifications.orgId, user.orgId));
    expect(notes.length).toBe(3);
    expect(notes.every((n) => n.kind === 'service_fee_unpaid')).toBe(true);

    const [clock] = await dbs.db.select().from(gameClock).where(eq(gameClock.worldId, seed.worldId));
    expect(clock.currentTick).toBe(72n);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM simulation_ticks WHERE status='completed'`)).toBe('72');
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM outbox_events WHERE event_type='TickCompleted'`)).toBe('72');

    // re-running the same ticks (sequentially and concurrently) changes nothing
    const before = await snapshot();
    await sim.rerunTick(seed.worldId, 72n);
    await sim.rerunTick(seed.worldId, 48n);
    await Promise.all([sim.rerunTick(seed.worldId, 72n), sim.rerunTick(seed.worldId, 72n), sim.rerunTick(seed.worldId, 24n)]);
    expect(await snapshot()).toEqual(before);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM outbox_events WHERE event_type='TickCompleted'`)).toBe('72');

    // concurrent runTick: Redis lock lets exactly one through
    const conc = await Promise.all([sim.runTick(seed.worldId), sim.runTick(seed.worldId)]);
    expect(conc.map((c) => c.status).sort()).toEqual(['completed', 'locked']);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM feeding_records WHERE batch_id=${b.id}`)).toBe('73');

    // reconciliation
    const rec = await app.get(ReconciliationService).reconcile(seed.worldId);
    expect(rec.ok).toBe(true);
    expect(await inventoryReconciles()).toEqual([]);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM ledger_accounts WHERE balance < 0 AND NOT allow_negative`)).toBe('0');
  });

  it('service fee is paid when cash is available (investor → npc_farm)', async () => {
    expect((await claim()).status).toBe(201);
    await dbs.tx((tx) =>
      ledger.post(tx, {
        worldId: seed.worldId,
        txType: 'test_topup',
        idempotencyKey: 'topup-1',
        postings: [
          { account: { system: 'mint' }, amount: -100n * VSOM },
          { account: { orgId: user.orgId, code: 'cash' }, amount: 100n * VSOM },
        ],
      }),
    );
    await sim.advance(seed.worldId, 24);
    expect(await cash(user.orgId)).toBe(40n * VSOM);
    expect(await cash(seed.orgs.npcFarm)).toBe(60n * VSOM);
    expect((await batchOf(user.orgId)).stressBp).toBe(0);
    await sim.rerunTick(seed.worldId, 24n);
    expect(await cash(user.orgId)).toBe(40n * VSOM);
    // day 2: 40 < 60 → unpaid, no overdraft
    await sim.advance(seed.worldId, 24);
    expect(await cash(user.orgId)).toBe(40n * VSOM);
    expect((await dbs.db.select().from(notifications).where(eq(notifications.orgId, user.orgId))).length).toBe(1);
  });

  it('starving (auto-feed off) for 2 days → productivity 0, health drops; feed untouched', async () => {
    expect((await claim()).status).toBe(201);
    const b0 = await batchOf(user.orgId);
    const put = await http()
      .put(`/animals/batches/${b0.id}/feeding-policy`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Org-Id', user.orgId)
      .send({ autoFeed: false });
    expect(put.status).toBe(200);
    expect(put.body.autoFeed).toBe(false);

    await sim.advance(seed.worldId, 48);
    const b = await batchOf(user.orgId);
    expect(b).toMatchObject({ productivityBp: 0, hungerBp: 5000, healthBp: 8500, status: 'alive' });
    expect(D(await feedOf(user.orgId)).toString()).toBe('0.36');
    expect(D(await eggsOf(user.orgId)).toNumber()).toBe(0);

    const list = await http().get('/farms/animals').set('Authorization', `Bearer ${user.accessToken}`).set('X-Org-Id', user.orgId);
    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({ id: b.id, productivityBp: 0, healthBp: 8500, autoFeed: false });
    const one = await http().get(`/animals/batches/${b.id}`).set('Authorization', `Bearer ${user.accessToken}`).set('X-Org-Id', user.orgId);
    expect(one.status).toBe(200);
    expect(one.body.history.production.length).toBe(2);
    // other org cannot see it
    const other = await createTestUser(dbs, { worldCode: 'main' });
    const denied = await http().get(`/animals/batches/${b.id}`).set('Authorization', `Bearer ${other.accessToken}`).set('X-Org-Id', other.orgId);
    expect(denied.status).toBe(404);
  });

  it('7 days without feed → dead; dead batch stops consuming and paying', async () => {
    expect((await claim()).status).toBe(201);
    const b0 = await batchOf(user.orgId);
    await dbs.db.update(animalBatches).set({ autoFeed: false }).where(eq(animalBatches.id, b0.id));
    await sim.advance(seed.worldId, 7 * 24);
    const b = await batchOf(user.orgId);
    expect(b.status).toBe('dead');
    expect(b.healthBp).toBe(0);
    await sim.advance(seed.worldId, 24);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM feeding_records WHERE batch_id=${b.id}`)).toBe(String(7 * 24));
  });

  it('crash recovery: a failed tick is re-run before the clock moves', async () => {
    expect((await claim()).status).toBe(201);
    const reg = app.get(TickStageRegistry);
    let fail = true;
    reg.register({ name: 'test.flaky', order: 45, run: async () => { if (fail) throw new Error('boom'); } });
    await expect(sim.runTick(seed.worldId)).rejects.toThrow('boom');
    const [t1] = await dbs.db.select().from(simulationTicks).where(and(eq(simulationTicks.worldId, seed.worldId), eq(simulationTicks.tickNo, 1n)));
    expect(t1.status).toBe('failed');
    expect(t1.error).toContain('test.flaky');
    fail = false;
    const r = await sim.runTick(seed.worldId);
    expect(r).toMatchObject({ status: 'completed', tick: 1n, recovered: true });
    const r2 = await sim.runTick(seed.worldId);
    expect(r2.tick).toBe(2n);
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM feeding_records`)).toBe('2');
  });

  it('water connection: consumption recorded each tick; capacity deficit → interrupted + event', async () => {
    expect((await claim()).status).toBe(201);
    const [conn] = await dbs.db
      .insert(utilityConnections)
      .values({ orgId: seed.orgs.npcFarm, buildingId: seed.buildings.henhouse, utility: 'water' })
      .returning();
    await sim.advance(seed.worldId, 2);
    const rows = await dbs.db.select().from(utilityConsumption).where(eq(utilityConsumption.connectionId, conn.id));
    expect(rows.length).toBe(2);
    expect(rows.every((x) => D(x.requested).eq(x.delivered) && D(x.requested).gt(0))).toBe(true);

    // deficit branch: a config with a per-connection capacity below demand
    const capped = new UtilitiesStage({
      get: async () => ({ ...ECONOMY_CONFIG_V1, utilities: { ...ECONOMY_CONFIG_V1.utilities, waterCapacityLPerTick: '0.005' } as any }),
    });
    await capped.run(dbs, buildTickContext(seed.worldId, 3n, 24));
    const [c3] = await dbs.db.select().from(utilityConsumption).where(and(eq(utilityConsumption.connectionId, conn.id), eq(utilityConsumption.gameTick, 3n)));
    expect(D(c3.delivered).toString()).toBe('0.005');
    const [after] = await dbs.db.select().from(utilityConnections).where(eq(utilityConnections.id, conn.id));
    expect(after.status).toBe('interrupted');
    expect(await scalar(sql`SELECT COUNT(*)::text AS v FROM outbox_events WHERE event_type='UtilitySupplyInterrupted'`)).toBe('1');
    // animals drink only the delivered share at tick 3
    await sim.runTick(seed.worldId);
    const b = await batchOf(user.orgId);
    const w = await scalar(sql`SELECT water_l::text AS v FROM feeding_records WHERE batch_id=${b.id} AND game_tick=3`);
    expect(D(w).lt('0.0104')).toBe(true);
  });
});

describe('clock endpoints', () => {
  it('GET /clock and admin pause/resume/tick', async () => {
    const admin = await createTestUser(dbs, { worldCode: 'main', roles: ['admin'] });
    const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.accessToken}` });
    const g = await http().get('/clock').set(auth(user));
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ currentTick: '0', gameDay: '0', ticksPerGameDay: 24, paused: false, season: 'spring' });

    expect((await http().post('/admin/clock/pause').set(auth(user)).send({})).status).toBe(403);
    const p = await http().post('/admin/clock/pause').set(auth(admin)).send({});
    expect(p.status).toBe(200);
    expect(p.body.paused).toBe(true);
    expect((await sim.runTick(seed.worldId)).status).toBe('paused');
    const t = await http().post('/admin/clock/tick').set(auth(admin)).send({});
    expect(t.status).toBe(200);
    expect(t.body).toMatchObject({ status: 'completed', tick: '1' });
    const r = await http().post('/admin/clock/resume').set(auth(admin)).send({});
    expect(r.body).toMatchObject({ paused: false, currentTick: '1' });
  });
});
