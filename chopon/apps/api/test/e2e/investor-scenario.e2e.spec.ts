/**
 * Mandatory investor scenario (ECONOMY.md §6, ROADMAP.md §3.5) against the fully assembled AppModule over HTTP.
 *
 * Direct (non-HTTP) access is used only for:
 *  - resetDb / seedWorld (test fixture);
 *  - granting the 'admin' global role to a dev-login user (INSERT user_roles) so POST /admin/clock/tick can drive the clock;
 *  - a test mint (system:mint → buyer cash) through LedgerApi.post, because the buyer has no other money source
 *    (its own starter bonus is spent entirely by the starter kit);
 *  - SimulationService.rerunTick (step 9; there is no HTTP route for re-running a completed tick);
 *  - read-only SQL / ReconciliationService for DB- and ledger-level assertions.
 */
process.env.NODE_ENV = 'test';
process.env.AUTH_DEV_LOGIN = 'true';
process.env.WORLD_CODE = 'main';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestPool, resetDb, testPool } from '../helpers/db';

/* eslint-disable @typescript-eslint/no-explicit-any */
let app: INestApplication;
let dbs: any;
let seed: any;
let keySeq = 0;
const log: Record<string, unknown> = {};

interface Actor { token: string; orgId: string; userId: string }
let investor: Actor;
let buyer: Actor;
let admin: Actor;

const http = () => request(app.getHttpServer());
const authed = (a: Actor, r: request.Test, org = true) => {
  r.set('Authorization', `Bearer ${a.token}`);
  if (org) r.set('X-Org-Id', a.orgId);
  return r;
};
const get = (a: Actor, path: string) => authed(a, http().get(`/api/v1${path}`));
const postKey = (a: Actor, path: string, body: unknown, key = `e2e-${++keySeq}`) =>
  authed(a, http().post(`/api/v1${path}`)).set('Idempotency-Key', key).send(body as object);

const q = async <T = any>(text: string, params: unknown[] = []): Promise<T[]> => (await testPool().query(text, params)).rows as T[];
const one = async <T = any>(text: string, params: unknown[] = []): Promise<T> => (await q<T>(text, params))[0];

async function devLogin(phone: string, name: string): Promise<Actor> {
  const r = await http().post('/api/v1/auth/dev-login').send({ phone, name });
  expect(r.status).toBe(200);
  const token = r.body.accessToken as string;
  const me = await http().get('/api/v1/users/me').set('Authorization', `Bearer ${token}`);
  expect(me.status).toBe(200);
  expect(me.body.organizations).toHaveLength(1);
  expect(me.body.organizations[0].kind).toBe('player');
  return { token, orgId: me.body.organizations[0].id, userId: me.body.id };
}

async function tick(): Promise<bigint> {
  const r = await authed(admin, http().post('/api/v1/admin/clock/tick'), false).send({});
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.status).toBe('completed');
  return BigInt(r.body.tick);
}
async function advance(n: number) {
  for (let i = 0; i < n; i++) await tick();
}

const cashOf = async (orgId: string, code = 'cash'): Promise<bigint> => {
  const r = await one<{ b: string }>(`SELECT COALESCE((SELECT balance::text FROM ledger_accounts WHERE org_id=$1 AND code=$2),'0') b`, [orgId, code]);
  return BigInt(r.b);
};
const sysBal = async (code: string): Promise<bigint> => {
  const r = await one<{ b: string }>(`SELECT COALESCE((SELECT balance::text FROM ledger_accounts WHERE org_id IS NULL AND code=$1 AND world_id=$2),'0') b`, [`system:${code}`, seed.worldId]);
  return BigInt(r.b);
};
const wallet = async (a: Actor) => {
  const r = await get(a, '/wallets');
  expect(r.status).toBe(200);
  const acc = (code: string) => BigInt(r.body.data.accounts.find((x: any) => x.code === code)?.balance ?? '0');
  return { cash: BigInt(r.body.data.cash), escrow: acc('escrow') };
};
const eggQty = async (orgId: string, wh?: string): Promise<string> =>
  (await one<{ s: string }>(
    `SELECT COALESCE(SUM(b.quantity),0)::numeric(20,4)::text s FROM inventory_batches b JOIN products p ON p.id=b.product_id
     WHERE p.sku='egg' AND b.org_id=$1 ${wh ? 'AND b.warehouse_id=$2' : ''}`, wh ? [orgId, wh] : [orgId])).s;

/** Fingerprint of everything that a re-run / rejected request must not change. */
async function snapshot() {
  const counts = await one(`SELECT
    (SELECT COUNT(*) FROM journal_entries) je, (SELECT COUNT(*) FROM ledger_postings) lp,
    (SELECT COUNT(*) FROM inventory_movements) im, (SELECT COUNT(*) FROM inventory_reservations) ir,
    (SELECT COUNT(*) FROM inventory_reservations WHERE status='active') ira,
    (SELECT COUNT(*) FROM inventory_batches) ib, (SELECT COUNT(*) FROM feeding_records) fr,
    (SELECT COUNT(*) FROM animal_production_records) apr, (SELECT COUNT(*) FROM shipments) sh,
    (SELECT COUNT(*) FROM shipment_events) se, (SELECT COUNT(*) FROM market_orders) mo,
    (SELECT COUNT(*) FROM market_trades) mt, (SELECT COUNT(*) FROM notifications) n,
    (SELECT COUNT(*) FROM utility_consumption) uc, (SELECT COUNT(*) FROM idempotency_keys) ik`);
  const balances = await q(`SELECT id, balance::text FROM ledger_accounts ORDER BY id`);
  const batches = await q(`SELECT id, quantity::text, reserved::text, cost_basis::text FROM inventory_batches ORDER BY id`);
  const animals = await q(`SELECT id, health_bp, hunger_bp, thirst_bp, stress_bp, productivity_bp, product_accum::text, age_ticks::text, status, version FROM animal_batches ORDER BY id`);
  const orders = await q(`SELECT id, status, filled::text, escrow_held::text, version FROM market_orders ORDER BY id`);
  const ships = await q(`SELECT id, status, version FROM shipments ORDER BY id`);
  return JSON.stringify({ counts, balances, batches, animals, orders, ships });
}

beforeAll(async () => {
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/bootstrap');
  const { DbService } = await import('../../src/common/db/db.service');
  const { seedWorld } = await import('../../src/db/seed');
  await resetDb();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  dbs = app.get(DbService);
  seed = await seedWorld(dbs.db, 'main');

  // Admin used only to drive POST /admin/clock/tick.
  admin = await devLogin('+998900000001', 'Admin');
  await testPool().query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code='admin' ON CONFLICT DO NOTHING`, [admin.userId]);
});

afterAll(async () => {
  // eslint-disable-next-line no-console
  console.log('E2E OBSERVED', JSON.stringify(log, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
  await app?.close();
  await closeTestPool();
});

describe('investor scenario (ECONOMY §6 / ROADMAP §3.5)', () => {
  let batchId: string;
  let buyOrderId: string;
  let tradeBuyer: any;
  let tradeNpc: any;

  it('1. investor registers via dev-login, /users/me gives the player org', async () => {
    investor = await devLogin('+998901112233', 'Investor');
    expect(investor.orgId).toMatch(/^[0-9a-f-]{36}$/);
    const r = await get(investor, '/wallets');
    expect(r.status).toBe(200);
    expect(r.body.data.cash).toBe('0');
  });

  it('2. starter kit: cash 0, 1 hen, 0.36 kg feed at npc_farm; replay identical; new key rejected', async () => {
    const key = 'starter-kit-investor-1';
    const r = await postKey(investor, '/investments/starter-kit', undefined, key);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ bonus: '500000', henPrice: '365000', feedQuantity: '0.3600', feedPrice: '135000', total: '500000', cash: '0' });
    batchId = r.body.batchId;
    log.starterKit = r.body;

    expect((await wallet(investor)).cash).toBe(0n);
    const animals = await get(investor, '/farms/animals');
    expect(animals.status).toBe(200);
    expect(animals.body.data).toHaveLength(1);
    expect(String(animals.body.data[0].headCount)).toBe('1');

    const feed = await get(investor, '/inventory/batches?productSku=layer_feed');
    expect(feed.status).toBe(200);
    expect(feed.body.items).toHaveLength(1);
    expect(feed.body.items[0].warehouseId).toBe(seed.warehouses.farmFeed);
    expect(Number(feed.body.items[0].quantity)).toBe(0.36);
    const wh = await one(`SELECT org_id FROM warehouses WHERE id=$1`, [seed.warehouses.farmFeed]);
    expect(wh.org_id).toBe(seed.orgs.npcFarm);
    const fb = await one(`SELECT org_id FROM inventory_batches WHERE id=$1`, [feed.body.items[0].id]);
    expect(fb.org_id).toBe(investor.orgId);

    // ledger chain: mint −5000, hatchery +3650, feed mill +1350
    expect(await sysBal('mint')).toBe(-500000n);
    expect(await cashOf(seed.orgs.npcHatchery)).toBe(365000n);
    expect(await cashOf(seed.orgs.npcFeedMill)).toBe(135000n);

    const before = await snapshot();
    const replay = await postKey(investor, '/investments/starter-kit', undefined, key);
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(r.body);
    expect(await snapshot()).toBe(before);

    const again = await postKey(investor, '/investments/starter-kit', undefined, 'starter-kit-investor-2');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('starter_kit_already_claimed');
    // the only change allowed is nothing (failed idempotency row is deleted)
    expect(await snapshot()).toBe(before);
  });

  it('3. three game days (72 ticks): feed → 0, eggs produced only from consumed feed', async () => {
    // Buyer must exist & bid before the day-3 end so it has time priority over the NPC grocery at the band ceiling.
    await advance(71);
    buyer = await devLogin('+998907778899', 'Xaridor');

    // 8d (done early, before buyer has any money): missing Idempotency-Key → 428, no side effects
    const before = await snapshot();
    const noKey = await authed(buyer, http().post('/api/v1/investments/starter-kit')).send({});
    expect(noKey.status).toBe(428);
    expect(noKey.body.error.code).toBe('idempotency_key_required');
    expect(await snapshot()).toBe(before);

    // test mint: system:mint → buyer cash 5 000 VSOM (documented: no in-game source for a second player's free cash)
    const { LEDGER_API } = await import('../../src/modules/ledger/ledger.contract');
    const ledger = app.get(LEDGER_API) as any;
    await dbs.tx((tx: any) => ledger.post(tx, {
      worldId: seed.worldId, txType: 'test_mint', idempotencyKey: 'e2e:mint:buyer',
      postings: [{ account: { system: 'mint' }, amount: -500000n }, { account: { orgId: buyer.orgId, code: 'cash' }, amount: 500000n }],
    }));

    const bid = await postKey(buyer, '/market/orders', {
      productSku: 'egg', side: 'buy', type: 'limit', quantity: '1', limitPrice: '100000', warehouseId: seed.warehouses.farmEggs,
    });
    expect(bid.status, JSON.stringify(bid.body)).toBe(201);
    expect(bid.body.trades).toHaveLength(0);
    expect(bid.body.order.escrowHeld).toBe('100000');
    buyOrderId = bid.body.order.id;

    const t = await tick();
    expect(t).toBe(72n);

    const feedRow = await one(`SELECT COALESCE(SUM(b.quantity),0)::text s FROM inventory_batches b JOIN products p ON p.id=b.product_id
      WHERE p.sku='layer_feed' AND b.org_id=$1`, [investor.orgId]);
    expect(Number(feedRow.s)).toBe(0);

    const eggs = await eggQty(investor.orgId, seed.warehouses.farmEggs);
    log.eggsAfter3Days = eggs;
    expect(eggs).toBe('2.0000');

    const fr = await one(`SELECT COUNT(*)::int n, SUM(feed_kg)::text kg, MIN(game_tick)::text mn, MAX(game_tick)::text mx FROM feeding_records WHERE batch_id=$1`, [batchId]);
    expect(fr.n).toBe(72);
    expect(Number(fr.kg)).toBe(0.36);
    expect([fr.mn, fr.mx]).toEqual(['1', '72']);
    const feedMov = await one(`SELECT SUM(delta)::text d, COUNT(*)::int n FROM inventory_movements WHERE reason='feed' AND source_type='animal_batch' AND source_id=$1`, [batchId]);
    expect(Number(feedMov.d)).toBe(-0.36);

    // every egg movement ↔ production record; every producing day had feed consumed that day
    const prod = await q(`SELECT game_day::text gday, quantity::text qty, movement_id FROM animal_production_records WHERE batch_id=$1 ORDER BY game_day`, [batchId]);
    log.production = prod;
    expect(prod).toHaveLength(3);
    const eggMoves = await q(`SELECT m.id, m.delta::text, m.reason, m.source_type, m.source_id, b.org_id, b.warehouse_id
      FROM inventory_movements m JOIN inventory_batches b ON b.id=m.batch_id JOIN products p ON p.id=b.product_id
      WHERE p.sku='egg' AND m.delta > 0`);
    expect(eggMoves.length).toBeGreaterThan(0);
    for (const m of eggMoves) {
      expect(m.reason).toBe('animal_product');
      expect(m.source_type).toBe('animal_batch');
      expect(m.source_id).toBe(batchId);
      expect(m.org_id).toBe(investor.orgId);
      const pr = prod.find((p) => p.movement_id === m.id);
      expect(pr, `movement ${m.id} has a production record`).toBeTruthy();
      expect(Number(pr!.qty)).toBe(Number(m.delta));
      const day = BigInt(pr!.gday);
      const fed = await one(`SELECT SUM(feed_kg)::text kg FROM feeding_records WHERE batch_id=$1 AND game_tick BETWEEN $2 AND $3`,
        [batchId, ((day - 1n) * 24n + 1n).toString(), (day * 24n).toString()]);
      expect(Number(fed.kg)).toBeGreaterThan(0);
    }
    for (const p of prod.filter((x) => Number(x.qty) > 0)) expect(eggMoves.some((m) => m.id === p.movement_id)).toBe(true);
    expect(eggMoves.reduce((s, m) => s + Number(m.delta), 0)).toBe(2);
    log.animal = await one(`SELECT health_bp, hunger_bp, stress_bp, productivity_bp, product_accum::text FROM animal_batches WHERE id=$1`, [batchId]);
  });

  it('4. player buy order × investor sell order match; NPC grocery buys ≥ 1 egg/day from the lone investor', async () => {
    const npcOrder = await one(`SELECT o.id, o.limit_price::text price, o.quantity::text qty, o.created_at FROM market_orders o
      WHERE o.org_id=$1 AND o.status IN ('open','partially_filled')`, [seed.orgs.npcGrocery]);
    expect(npcOrder).toBeTruthy();
    log.groceryOrder = npcOrder;
    const book = await get(investor, '/market/products/egg/book');
    expect(book.status).toBe(200);
    log.bookBefore = book.body;

    // investor sells 1 egg; buyer's bid (same price as grocery, earlier) gets it
    const sell = await postKey(investor, '/market/orders', {
      productSku: 'egg', side: 'sell', type: 'limit', quantity: '1', limitPrice: '80000', warehouseId: seed.warehouses.farmEggs,
    });
    expect(sell.status, JSON.stringify(sell.body)).toBe(201);
    expect(sell.body.trades).toHaveLength(1);
    tradeBuyer = sell.body.trades[0];
    expect(tradeBuyer.buyOrderId).toBe(buyOrderId);
    expect(tradeBuyer.buyerOrgId).toBe(buyer.orgId);
    expect(tradeBuyer.sellerOrgId).toBe(investor.orgId);
    expect(tradeBuyer.price).toBe('100000'); // resting order price
    expect(tradeBuyer.amount).toBe('100000');
    expect(tradeBuyer.fee).toBe('2000');
    expect(sell.body.order.status).toBe('filled');

    // NPC path: investor alone sells its remaining egg to the grocery bid (fair-share floor ≥ 1 egg/day)
    const sell2 = await postKey(investor, '/market/orders', {
      productSku: 'egg', side: 'sell', type: 'limit', quantity: '1', limitPrice: '80000', warehouseId: seed.warehouses.farmEggs,
    });
    expect(sell2.status, JSON.stringify(sell2.body)).toBe(201);
    expect(sell2.body.trades).toHaveLength(1);
    tradeNpc = sell2.body.trades[0];
    expect(tradeNpc.buyerOrgId).toBe(seed.orgs.npcGrocery);
    expect(tradeNpc.quantity).toBe('1.0000');
    log.trades = { tradeBuyer, tradeNpc };
    expect(await eggQty(investor.orgId)).toBe('0.0000');
  });

  it('5. shipments created → delivered at eta; settlement buyer escrow → seller (−fee), fees, freight', async () => {
    const ships = await get(investor, '/logistics/shipments');
    expect(ships.status).toBe(200);
    const sB = ships.body.data.find((s: any) => s.tradeId === tradeBuyer.id);
    const sN = ships.body.data.find((s: any) => s.tradeId === tradeNpc.id);
    expect(sB && sN).toBeTruthy();
    expect(sB.id).toBe(tradeBuyer.shipmentId);
    expect(sB.status).toBe('pending');
    expect(sB.payerOrgId).toBe(buyer.orgId);
    expect(sB.carrierOrgId).toBe(seed.orgs.npcLogistics);
    const freight = BigInt(sB.cost);
    log.freight = freight;
    expect(freight).toBe(24000n); // 20 VSOM/km × 12 km

    // before delivery: seller not paid yet, buyer escrow holds the amount, buyer paid freight
    expect(await cashOf(investor.orgId)).toBe(0n);
    const wb0 = await wallet(buyer);
    expect(wb0.escrow).toBe(100000n);
    expect(wb0.cash).toBe(500000n - 100000n - freight);
    expect(await cashOf(seed.orgs.npcLogistics)).toBe(2n * freight);
    const fees0 = await sysBal('fees');
    expect(fees0).toBe(0n);

    const eta = BigInt(sB.etaTick);
    let now = 72n;
    let sawInTransit = false;
    while (now < eta) {
      now = await tick();
      const s = await get(buyer, `/logistics/shipments/${sB.id}`);
      if (s.body.status === 'in_transit') sawInTransit = true;
      if (now < eta) expect(s.body.status).toBe('in_transit');
    }
    expect(sawInTransit || eta === 73n).toBe(true);
    const done = await get(buyer, `/logistics/shipments/${sB.id}`);
    expect(done.body.status).toBe('delivered');
    expect(done.body.events.map((e: any) => e.status)).toEqual(['pending', 'in_transit', 'delivered']);
    log.deliveredTick = done.body.deliveredTick;

    // buyer holds the egg in its destination warehouse
    const bInv = await get(buyer, '/inventory/batches?productSku=egg');
    expect(bInv.body.items).toHaveLength(1);
    expect(bInv.body.items[0].warehouseId).toBe(seed.warehouses.farmEggs);
    expect(Number(bInv.body.items[0].quantity)).toBe(1);
    const inMove = await one(`SELECT reason, source_id FROM inventory_movements WHERE batch_id=$1 AND delta>0`, [bInv.body.items[0].id]);
    expect(inMove).toEqual({ reason: 'shipment_in', source_id: sB.id });
    expect(await eggQty(seed.orgs.npcGrocery)).toBe('1.0000');

    // money
    const sellerCash = await cashOf(investor.orgId);
    log.investorCashAfterDelivery = sellerCash;
    expect(sellerCash).toBe(2n * (100000n - 2000n)); // two settlements, each amount − fee
    expect(await sysBal('fees')).toBe(4000n);
    const wb = await wallet(buyer);
    expect(wb.escrow).toBe(0n);
    expect(wb.cash).toBe(500000n - 100000n - freight);
    log.buyerAfter = wb;
    expect(await cashOf(seed.orgs.npcLogistics)).toBe(2n * freight);
    const tr = await q(`SELECT status, fee::text FROM market_trades ORDER BY created_at`);
    expect(tr).toEqual([{ status: 'settled', fee: '2000' }, { status: 'settled', fee: '2000' }]);
    const bo = await one(`SELECT status, escrow_held::text FROM market_orders WHERE id=$1`, [buyOrderId]);
    expect(bo).toEqual({ status: 'filled', escrow_held: '0' });
  });

  it('6. investor P&L: /investments/portfolio and /transactions agree with ledger postings', async () => {
    const pf = await get(investor, '/investments/portfolio');
    expect(pf.status).toBe(200);
    log.portfolio = pf.body;
    const all: any[] = [];
    let cursor: string | null = null;
    do {
      const r = await get(investor, `/transactions?limit=200${cursor ? `&cursor=${cursor}` : ''}`);
      expect(r.status).toBe(200);
      all.push(...r.body.data);
      cursor = r.body.page.nextCursor;
    } while (cursor);
    const cashPostings = all.flatMap((e) => e.postings.filter((p: any) => p.code === 'cash').map((p: any) => ({ t: e.txType, a: BigInt(p.amount) })));
    const ledgerCash = await cashOf(investor.orgId);
    const sumCash = cashPostings.reduce((s, p) => s + p.a, 0n);
    expect(sumCash).toBe(ledgerCash);
    expect(BigInt(pf.body.cash)).toBe(ledgerCash);

    const dbSum = await one(`SELECT SUM(p.amount)::text s, COUNT(DISTINCT p.entry_id)::int n FROM ledger_postings p
      JOIN ledger_accounts a ON a.id=p.account_id WHERE a.org_id=$1`, [investor.orgId]);
    expect(all.length).toBe(dbSum.n);

    const byType = new Map<string, bigint>();
    for (const p of cashPostings) byType.set(p.t, (byType.get(p.t) ?? 0n) + p.a);
    log.investorCashByTxType = Object.fromEntries([...byType].map(([k, v]) => [k, v.toString()]));
    expect(BigInt(pf.body.capitalIn)).toBe(byType.get('starter_bonus'));
    expect(BigInt(pf.body.capitalIn)).toBe(500000n);
    expect(byType.get('animal_purchase')).toBe(-365000n);
    expect(byType.get('feed_purchase')).toBe(-135000n);
    expect(byType.get('trade_settlement')).toBe(196000n);
    expect(byType.has('service_fee')).toBe(false); // investor had 0 cash on days 1-3 → fees unpaid (stress), never overdrawn
    // portfolio flow totals reconcile with the per-type ledger sums
    expect(BigInt(pf.body.totalRevenue)).toBe(196000n);
    expect(BigInt(pf.body.totalExpense)).toBe(135000n);
    expect(BigInt(pf.body.capitalIn) + byType.get('animal_purchase')! + BigInt(pf.body.totalRevenue) - BigInt(pf.body.totalExpense)).toBe(ledgerCash);
    expect(BigInt(pf.body.equity)).toBe(BigInt(pf.body.cash) + BigInt(pf.body.assetsValue) + BigInt(pf.body.inventoryValue));
    expect(BigInt(pf.body.pnl)).toBe(BigInt(pf.body.equity) - BigInt(pf.body.capitalIn));
    const unpaid = await one(`SELECT COUNT(*)::int n FROM notifications WHERE org_id=$1 AND kind='service_fee_unpaid'`, [investor.orgId]);
    log.serviceFeeUnpaidNotifications = unpaid.n;
  });

  it('8. anti-cheat over HTTP', async () => {
    const base = { productSku: 'egg', side: 'sell', type: 'limit', quantity: '1', limitPrice: '100000', warehouseId: seed.warehouses.farmEggs };
    let before = await snapshot();
    for (const extra of [{ price: '1' }, { balance: '99999999' }]) {
      const r = await postKey(investor, '/market/orders', { ...base, ...extra });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('forbidden_field');
    }
    // failed requests leave no idempotency rows and no other trace
    expect(await snapshot()).toBe(before);

    // selling more eggs than owned → 409 insufficient_inventory, no side effects
    before = await snapshot();
    const over = await postKey(investor, '/market/orders', { ...base, quantity: '5', limitPrice: '90000' });
    expect(over.status, JSON.stringify(over.body)).toBe(409);
    expect(over.body.error.code).toBe('insufficient_inventory');
    expect(await snapshot()).toBe(before);

    // self-trade: buyer (owns 1 egg now) posts crossing sell & buy → no match
    const ref = (await get(buyer, '/market/products/egg/book')).body;
    log.bookAfterTrades = ref;
    const high = ref.band.high as string; // above the grocery bid → only the own buy could cross
    const s = await postKey(buyer, '/market/orders', { ...base, limitPrice: high });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.trades).toHaveLength(0);
    const b = await postKey(buyer, '/market/orders', { ...base, side: 'buy', limitPrice: high });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect(b.body.trades).toHaveLength(0);
    expect(b.body.order.status).toBe('open');
    const tc = await one(`SELECT COUNT(*)::int n FROM market_trades WHERE buyer_org_id=seller_org_id`);
    expect(tc.n).toBe(0);
    // clean up: cancel both → escrow refunded, reservation released
    const cashBefore = await cashOf(buyer.orgId);
    for (const id of [s.body.order.id, b.body.order.id]) {
      const c = await authed(buyer, http().delete(`/api/v1/market/orders/${id}`));
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      expect(c.body.order.status).toBe('cancelled');
    }
    expect(await cashOf(buyer.orgId)).toBe(cashBefore + BigInt(high));
    expect(await cashOf(buyer.orgId, 'escrow')).toBe(0n);
  });

  it('7. global consistency: ledger reconciliation, inventory = Σ movements, no negative, no sourceless product', async () => {
    const { ReconciliationService } = await import('../../src/modules/ledger/reconciliation.service');
    const rec = await app.get(ReconciliationService).reconcile(seed.worldId);
    log.reconciliation = { ok: rec.ok, sum: rec.sumOfBalances, accounts: rec.accounts, mismatches: rec.mismatches.length };
    expect(rec.mismatches).toEqual([]);
    expect(rec.sumOfBalances).toBe(0n);
    expect(rec.sumOfPostings).toBe(0n);
    expect(rec.ok).toBe(true);

    const badQty = await q(`SELECT b.id, b.quantity::text, COALESCE(SUM(m.delta),0)::text s FROM inventory_batches b
      LEFT JOIN inventory_movements m ON m.batch_id=b.id GROUP BY b.id HAVING b.quantity <> COALESCE(SUM(m.delta),0)`);
    expect(badQty).toEqual([]);
    const badRes = await q(`SELECT b.id FROM inventory_batches b LEFT JOIN inventory_reservations r ON r.batch_id=b.id AND r.status='active'
      GROUP BY b.id HAVING b.reserved <> COALESCE(SUM(r.quantity),0)`);
    expect(badRes).toEqual([]);
    const neg = await q(`SELECT id, code, org_id, balance::text FROM ledger_accounts WHERE allow_negative=false AND balance < 0`);
    expect(neg).toEqual([]);
    const negInv = await q(`SELECT id FROM inventory_batches WHERE quantity < 0 OR reserved < 0 OR reserved > quantity`);
    expect(negInv).toEqual([]);
    const badReason = await q(`SELECT m.id, m.reason FROM inventory_movements m WHERE m.delta > 0
      AND m.reason NOT IN ('genesis','purchase','trade_in','production_in','animal_product','shipment_in')`);
    expect(badReason).toEqual([]);
    const badGenesis = await q(`SELECT m.id, o.kind FROM inventory_movements m JOIN inventory_batches b ON b.id=m.batch_id
      JOIN organizations o ON o.id=b.org_id WHERE m.reason='genesis' AND o.kind NOT IN ('npc','system')`);
    expect(badGenesis).toEqual([]);
    // every player-owned unit entered via a traced reason: purchase(starter kit) / animal_product / shipment_in
    const playerIn = await q(`SELECT DISTINCT m.reason FROM inventory_movements m JOIN inventory_batches b ON b.id=m.batch_id
      JOIN organizations o ON o.id=b.org_id WHERE m.delta > 0 AND o.kind='player' ORDER BY 1`);
    log.playerInReasons = playerIn.map((r) => r.reason);
    // money supply: only mint & npc_budget faucets can be negative
    const sys = await q(`SELECT code, balance::text FROM ledger_accounts WHERE org_id IS NULL ORDER BY code`);
    log.systemAccounts = sys;
    log.finalCash = {
      investor: await cashOf(investor.orgId), buyer: await cashOf(buyer.orgId), logistics: await cashOf(seed.orgs.npcLogistics),
      grocery: await cashOf(seed.orgs.npcGrocery), groceryEscrow: await cashOf(seed.orgs.npcGrocery, 'escrow'),
      hatchery: await cashOf(seed.orgs.npcHatchery), feedMill: await cashOf(seed.orgs.npcFeedMill), farm: await cashOf(seed.orgs.npcFarm),
    };
  });

  it('9. re-running completed ticks changes nothing (ledger, inventory, records)', async () => {
    const { SimulationService } = await import('../../src/modules/clock/simulation.service');
    const sim = app.get(SimulationService);
    const before = await snapshot();
    const current = BigInt((await one(`SELECT current_tick::text t FROM game_clock WHERE world_id=$1`, [seed.worldId])).t);
    log.currentTickBeforeRerun = current;
    for (const t of [1n, 24n, 48n, 72n, 73n, current]) await sim.rerunTick(seed.worldId, t);
    expect(await snapshot()).toBe(before);
    const st = await one(`SELECT COUNT(*)::int n FROM simulation_ticks WHERE world_id=$1 AND status<>'completed'`, [seed.worldId]);
    expect(st.n).toBe(0);
  });
});
