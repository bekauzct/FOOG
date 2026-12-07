import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DbService } from '../../common/db/db.service';
import { AppError } from '../../common/errors';
import { D } from '../../common/money';
import { organizations } from '../../db/schema';
import { seedWorld, SeedResult } from '../../db/seed';
import { closeTestPool, resetDb, testPool } from '../../../test/helpers/db';
import { InventoryService } from './inventory.service';

const dbs = new DbService();
const inv = new InventoryService();
let s: SeedResult;

async function playerOrg(name = 'Investor'): Promise<string> {
  const [o] = await dbs.db.insert(organizations).values({ worldId: s.worldId, name, kind: 'player' }).returning();
  return o.id;
}

async function batch(id: string) {
  const r = await testPool().query(`SELECT quantity, reserved, available, cost_basis FROM inventory_batches WHERE id = $1`, [id]);
  return r.rows[0] as { quantity: string; reserved: string; available: string; cost_basis: string };
}

async function expectAppError(p: Promise<unknown>, status: number, code?: string) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).getStatus()).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error('expected AppError');
}

async function assertReconciled() {
  const r = await testPool().query(`
    SELECT b.id, b.quantity, b.cost_basis, COALESCE(SUM(m.delta), 0) AS mq, COALESCE(SUM(m.cost_delta), 0) AS mc
    FROM inventory_batches b LEFT JOIN inventory_movements m ON m.batch_id = b.id
    GROUP BY b.id HAVING b.quantity <> COALESCE(SUM(m.delta), 0) OR b.cost_basis <> COALESCE(SUM(m.cost_delta), 0)`);
  expect(r.rows).toEqual([]);
  const res = await testPool().query(`
    SELECT b.id FROM inventory_batches b
    LEFT JOIN inventory_reservations r ON r.batch_id = b.id AND r.status = 'active'
    GROUP BY b.id HAVING b.reserved <> COALESCE(SUM(r.quantity), 0)`);
  expect(res.rows).toEqual([]);
}

const genesis = (warehouseId: string, productId: string, qty: string, cost: bigint, extra: Record<string, unknown> = {}) =>
  dbs.tx((tx) =>
    inv.receive(tx, {
      orgId: s.orgs.npcFarm,
      warehouseId,
      productId,
      quantity: D(qty),
      costBasis: cost,
      producedTick: 0n,
      reason: 'genesis',
      ...extra,
    }),
  );

describe('InventoryService', () => {
  beforeEach(async () => {
    await resetDb();
    s = await seedWorld(dbs.db, 'main');
  });
  afterAll(async () => {
    await assertReconciled();
    await dbs.onModuleDestroy();
    await closeTestPool();
  });

  it('refuses genesis for a player org; allows for npc; defaults expiry from shelf life', async () => {
    const player = await playerOrg();
    await expectAppError(
      dbs.tx((tx) =>
        inv.receive(tx, {
          orgId: player, warehouseId: s.warehouses.farmEggs, productId: s.products.egg, quantity: D(5), costBasis: 0n, producedTick: 0n, reason: 'genesis',
        }),
      ),
      403,
      'forbidden',
    );
    const { batchId } = await genesis(s.warehouses.farmEggs, s.products.egg, '5', 100n, { producedTick: 10n });
    const r = await testPool().query(`SELECT expires_tick FROM inventory_batches WHERE id = $1`, [batchId]);
    expect(r.rows[0].expires_tick).toBe(String(10 + 30 * 24));
    const ev = await testPool().query(`SELECT count(*)::int c FROM outbox_events WHERE event_type = 'InventoryReceived'`);
    expect(ev.rows[0].c).toBe(1);
    await expectAppError(genesis(s.warehouses.farmEggs, s.products.egg, '0', 0n), 400, 'validation_failed');
  });

  it('merges identical lots, splits different ones', async () => {
    const a = await genesis(s.warehouses.farmEggs, s.products.egg, '5', 100n);
    const b = await genesis(s.warehouses.farmEggs, s.products.egg, '3', 60n);
    const c = await genesis(s.warehouses.farmEggs, s.products.egg, '3', 60n, { quality: 90 });
    expect(b.batchId).toBe(a.batchId);
    expect(c.batchId).not.toBe(a.batchId);
    expect(await batch(a.batchId)).toMatchObject({ quantity: '8.0000', cost_basis: '160' });
  });

  it('reserve + consumeReserved uses FEFO across 3 batches with pro-rata cost', async () => {
    const wh = s.warehouses.farmEggs;
    const A = (await genesis(wh, s.products.egg, '10', 1000n, { expiresTick: 100n })).batchId;
    const B = (await genesis(wh, s.products.egg, '10', 333n, { expiresTick: 50n, producedTick: 5n })).batchId;
    const C = (await genesis(wh, s.products.egg, '10', 700n, { expiresTick: 200n })).batchId;
    const holderId = randomUUID();

    const res = await dbs.tx((tx) =>
      inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(15), holderType: 'market_order', holderId }),
    );
    expect(res.lines.map((l) => [l.batchId, l.quantity.toString()])).toEqual([[B, '10'], [A, '5']]);
    expect(res.total.toString()).toBe('15');
    expect(await batch(A)).toMatchObject({ reserved: '5.0000', available: '5.0000' });
    expect((await dbs.tx((tx) => inv.available(tx, s.orgs.npcFarm, wh, s.products.egg))).toString()).toBe('15');

    // partial consume of 12: B fully (10), then 2 of A
    const l1 = await dbs.tx((tx) => inv.consumeReserved(tx, 'market_order', holderId, 'trade_out', { quantity: D(12) }));
    expect(l1.map((l) => [l.batchId, l.quantity.toString(), l.costBasis])).toEqual([[B, '10', 333n], [A, '2', 200n]]);
    expect(await batch(B)).toMatchObject({ quantity: '0.0000', reserved: '0.0000', cost_basis: '0' });
    expect(await batch(A)).toMatchObject({ quantity: '8.0000', reserved: '3.0000', cost_basis: '800' });

    // rest
    const l2 = await dbs.tx((tx) => inv.consumeReserved(tx, 'market_order', holderId, 'trade_out'));
    expect(l2.map((l) => [l.batchId, l.quantity.toString(), l.costBasis])).toEqual([[A, '3', 300n]]);
    expect(await batch(A)).toMatchObject({ quantity: '5.0000', reserved: '0.0000', cost_basis: '500' });
    expect(await batch(C)).toMatchObject({ quantity: '10.0000', reserved: '0.0000' });

    const st = await testPool().query(`SELECT status, count(*)::int c FROM inventory_reservations WHERE holder_id = $1 GROUP BY status`, [holderId]);
    expect(st.rows).toEqual([{ status: 'consumed', c: 2 }]);
    // nothing left to consume
    expect(await dbs.tx((tx) => inv.consumeReserved(tx, 'market_order', holderId, 'trade_out'))).toEqual([]);
    await assertReconciled();
  });

  it('FIFO strategy ignores expiry', async () => {
    const wh = s.warehouses.farmEggs;
    const A = (await genesis(wh, s.products.egg, '1', 10n, { expiresTick: 500n, producedTick: 1n })).batchId;
    await genesis(wh, s.products.egg, '1', 10n, { expiresTick: 100n, producedTick: 2n });
    const r = await dbs.tx((tx) =>
      inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(1), strategy: 'FIFO', holderType: 'market_order', holderId: randomUUID() }),
    );
    expect(r.lines[0].batchId).toBe(A);
  });

  it('last unit takes the cost remainder (cost never sticks or goes negative)', async () => {
    const { batchId } = await genesis(s.warehouses.farmFeed, s.products.layerFeed, '3', 100n);
    const costs: bigint[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await dbs.tx((tx) =>
        inv.consume(tx, { orgId: s.orgs.npcFarm, warehouseId: s.warehouses.farmFeed, productId: s.products.layerFeed, quantity: D(1), reason: 'feed' }),
      );
      costs.push(r.lines[0].costBasis);
    }
    expect(costs).toEqual([33n, 33n, 34n]);
    expect(await batch(batchId)).toMatchObject({ quantity: '0.0000', cost_basis: '0' });
  });

  it('insufficient → 409 with string details and nothing changes; minQuality filters', async () => {
    const wh = s.warehouses.farmEggs;
    const A = (await genesis(wh, s.products.egg, '4', 40n)).batchId;
    await genesis(wh, s.products.egg, '10', 40n, { quality: 50 });
    const holderId = randomUUID();
    const err = await expectAppError(
      dbs.tx((tx) =>
        inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(5), minQuality: 80, holderType: 'market_order', holderId }),
      ),
      409,
      'insufficient_inventory',
    );
    expect(err.details).toEqual({ requested: '5', available: '4' });
    expect(await batch(A)).toMatchObject({ quantity: '4.0000', reserved: '0.0000' });
    const n = await testPool().query(`SELECT count(*)::int c FROM inventory_reservations`);
    expect(n.rows[0].c).toBe(0);

    // allowPartial consume takes what is there
    const r = await dbs.tx((tx) =>
      inv.consume(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(6), minQuality: 80, reason: 'adjustment', allowPartial: true }),
    );
    expect(r.consumed.toString()).toBe('4');
    // consume more than reserved → 409
    await dbs.tx((tx) =>
      inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(2), holderType: 'shipment', holderId }),
    );
    await expectAppError(dbs.tx((tx) => inv.consumeReserved(tx, 'shipment', holderId, 'shipment_out', { quantity: D(3) })), 409);
  });

  it('50 concurrent reserves of 1 against 20 available → exactly 20 succeed', async () => {
    const wh = s.warehouses.farmEggs;
    await genesis(wh, s.products.egg, '12', 120n, { expiresTick: 300n });
    await genesis(wh, s.products.egg, '8', 80n, { expiresTick: 400n });
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () =>
        dbs.tx((tx) =>
          inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(1), holderType: 'market_order', holderId: randomUUID() }),
        ),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toBe(20);
    expect(failed.every((f) => f.reason instanceof AppError && f.reason.code === 'insufficient_inventory')).toBe(true);
    expect((await dbs.tx((tx) => inv.available(tx, s.orgs.npcFarm, wh, s.products.egg))).toString()).toBe('0');
    await assertReconciled();
  });

  it('release restores availability', async () => {
    const wh = s.warehouses.farmEggs;
    const A = (await genesis(wh, s.products.egg, '10', 100n)).batchId;
    const holderId = randomUUID();
    await dbs.tx((tx) =>
      inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D('7.5'), holderType: 'market_order', holderId }),
    );
    expect(await batch(A)).toMatchObject({ reserved: '7.5000', available: '2.5000' });
    await dbs.tx((tx) => inv.release(tx, 'market_order', holderId));
    expect(await batch(A)).toMatchObject({ reserved: '0.0000', available: '10.0000' });
    await dbs.tx((tx) => inv.release(tx, 'market_order', holderId)); // no-op
    const st = await testPool().query(`SELECT status FROM inventory_reservations WHERE holder_id = $1`, [holderId]);
    expect(st.rows).toEqual([{ status: 'released' }]);
  });

  it('expire spoils the unreserved part once (idempotent) and hides expired stock', async () => {
    const wh = s.warehouses.farmEggs;
    const A = (await genesis(wh, s.products.egg, '10', 1000n, { expiresTick: 10n })).batchId;
    const B = (await genesis(wh, s.products.egg, '5', 50n, { expiresTick: 20n })).batchId;
    const holderId = randomUUID();
    await dbs.tx((tx) =>
      inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D(2), holderType: 'market_order', holderId }),
    );
    expect(await dbs.tx((tx) => inv.expire(tx, s.worldId, 10n))).toBe(1);
    expect(await batch(A)).toMatchObject({ quantity: '2.0000', reserved: '2.0000', cost_basis: '200' });
    expect(await batch(B)).toMatchObject({ quantity: '5.0000' });
    expect(await dbs.tx((tx) => inv.expire(tx, s.worldId, 10n))).toBe(0);
    const sp = await testPool().query(`SELECT delta, cost_delta, game_tick FROM inventory_movements WHERE reason = 'spoilage'`);
    expect(sp.rows).toEqual([{ delta: '-8.0000', cost_delta: '-800', game_tick: '10' }]);

    // once the clock passes B's expiry, it is no longer available even before expire() runs
    await testPool().query(`UPDATE game_clock SET current_tick = 20 WHERE world_id = $1`, [s.worldId]);
    expect((await dbs.tx((tx) => inv.available(tx, s.orgs.npcFarm, wh, s.products.egg))).toString()).toBe('0');
    expect(await dbs.tx((tx) => inv.expire(tx, s.worldId, 20n))).toBe(1);
    await assertReconciled();
  });

  it('custody: player-owned batch stored in npc_farm warehouse', async () => {
    const player = await playerOrg();
    const wh = s.warehouses.farmFeed;
    const { batchId } = await dbs.tx((tx) =>
      inv.receive(tx, { orgId: player, warehouseId: wh, productId: s.products.layerFeed, quantity: D('0.36'), costBasis: 135000n, producedTick: 0n, reason: 'purchase' }),
    );
    const row = await testPool().query(
      `SELECT b.org_id, w.org_id AS wh_org FROM inventory_batches b JOIN warehouses w ON w.id = b.warehouse_id WHERE b.id = $1`,
      [batchId],
    );
    expect(row.rows[0]).toEqual({ org_id: player, wh_org: s.orgs.npcFarm });
    expect((await dbs.tx((tx) => inv.available(tx, player, wh, s.products.layerFeed))).toString()).toBe('0.36');
    expect((await dbs.tx((tx) => inv.available(tx, s.orgs.npcFarm, wh, s.products.layerFeed))).toString()).toBe('0');
    // the warehouse owner cannot touch the investor's feed
    await expectAppError(
      dbs.tx((tx) => inv.consume(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.layerFeed, quantity: D('0.12'), reason: 'feed' })),
      409,
    );
    const r = await dbs.tx((tx) =>
      inv.consume(tx, { orgId: player, warehouseId: wh, productId: s.products.layerFeed, quantity: D('0.12'), reason: 'feed', gameTick: 24n }),
    );
    expect(r.lines[0].costBasis).toBe(45000n);
    expect(await batch(batchId)).toMatchObject({ quantity: '0.2400', cost_basis: '90000' });
  });

  it('mixed workload keeps batch.quantity == SUM(movements.delta)', async () => {
    const wh = s.warehouses.farmEggs;
    for (let i = 0; i < 5; i++) await genesis(wh, s.products.egg, '7.3333', 777n, { expiresTick: BigInt(30 + i * 7), producedTick: BigInt(i) });
    const ops = Array.from({ length: 30 }, (_, i) =>
      dbs.tx(async (tx) => {
        const holderId = randomUUID();
        await inv.reserve(tx, { orgId: s.orgs.npcFarm, warehouseId: wh, productId: s.products.egg, quantity: D('1.1'), holderType: 'market_order', holderId });
        if (i % 3 === 0) await inv.release(tx, 'market_order', holderId);
        else if (i % 3 === 1) await inv.consumeReserved(tx, 'market_order', holderId, 'trade_out', { quantity: D('0.7') });
        else await inv.consumeReserved(tx, 'market_order', holderId, 'trade_out');
      }),
    );
    await Promise.allSettled(ops);
    await dbs.tx((tx) => inv.expire(tx, s.worldId, 44n));
    await assertReconciled();
  });
});
