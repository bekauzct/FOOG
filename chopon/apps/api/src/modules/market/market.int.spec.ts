/**
 * Market + logistics integration tests against the real Postgres test DB (TEST_DATABASE_URL).
 * Services are wired by hand (real LedgerService / InventoryService / ConfigService).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPool, resetDb, testPool } from '../../../test/helpers/db';
import { DbService } from '../../common/db/db.service';
import { AppError } from '../../common/errors';
import { D, vsom } from '../../common/money';
import { organizations } from '../../db/schema';
import { seedWorld, SeedResult } from '../../db/seed';
import { ConfigService } from '../config/config.service';
import { ECONOMY_CONFIG_V1 } from '../config/economy-config';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import { ReconciliationService } from '../ledger/reconciliation.service';
import { LogisticsService, shippingQuote } from '../logistics/logistics.service';
import { MarketNpcService } from './market-npc.service';
import { MarketService, PlaceOrderInput } from './market.service';
import { upsertDailyPrices } from './market.stages';

process.env.DB_POOL_MAX = '40';
const dbs = new DbService();
const ledger = new LedgerService();
const inventory = new InventoryService();
const config = new ConfigService(dbs);
const logistics = new LogisticsService(dbs, ledger, inventory, config);
const market = new MarketService(dbs, ledger, inventory, config, logistics);
const npc = new MarketNpcService(dbs, market, ledger, inventory, config);
const recon = new ReconciliationService(dbs);

const cfg = ECONOMY_CONFIG_V1;
const FREIGHT = shippingQuote(cfg).cost; // 240 VSOM
const ETA = shippingQuote(cfg).etaTicks; // 3
const P = (vsomPrice: number) => vsom(vsomPrice);

let s: SeedResult;
let mintSeq = 0;

async function player(name = 'P'): Promise<string> {
  const [o] = await dbs.db.insert(organizations).values({ worldId: s.worldId, name, kind: 'player' }).returning();
  return o.id;
}
async function fund(orgId: string, amount: bigint) {
  await dbs.tx((tx) =>
    ledger.post(tx, {
      worldId: s.worldId, txType: 'test_mint', idempotencyKey: `test:mint:${++mintSeq}:${orgId}`,
      postings: [{ account: { system: 'mint' }, amount: -amount }, { account: { orgId, code: 'cash' }, amount }],
    }),
  );
}
/** Player stock stored in custody at the npc_farm egg warehouse. */
async function stock(orgId: string, qty: string, opts: { quality?: number; expiresTick?: bigint | null; sku?: 'egg' | 'layer_feed' } = {}) {
  const productId = opts.sku === 'layer_feed' ? s.products.layerFeed : s.products.egg;
  const warehouseId = opts.sku === 'layer_feed' ? s.warehouses.farmFeed : s.warehouses.farmEggs;
  return dbs.tx((tx) =>
    inventory.receive(tx, {
      orgId, warehouseId, productId, quantity: D(qty), costBasis: BigInt(D(qty).mul(63750).toFixed(0)),
      quality: opts.quality ?? 100, producedTick: 0n, expiresTick: opts.expiresTick, reason: 'purchase',
    }),
  );
}
const cash = (orgId: string) => dbs.tx((tx) => ledger.balance(tx, s.worldId, { orgId, code: 'cash' }));
const escrow = (orgId: string) => dbs.tx((tx) => ledger.balance(tx, s.worldId, { orgId, code: 'escrow' }));
const fees = () => dbs.tx((tx) => ledger.balance(tx, s.worldId, { system: 'fees' }));
async function qtyAt(orgId: string, warehouseId: string, productId = s.products.egg) {
  const r = await testPool().query(
    `SELECT COALESCE(SUM(quantity),0) q, COALESCE(SUM(available),0) a FROM inventory_batches WHERE org_id=$1 AND warehouse_id=$2 AND product_id=$3`,
    [orgId, warehouseId, productId]);
  return { q: D(r.rows[0].q), a: D(r.rows[0].a) };
}
async function setTick(t: bigint) {
  await testPool().query(`UPDATE game_clock SET current_tick = $2 WHERE world_id = $1`, [s.worldId, t.toString()]);
}

const sell = (orgId: string, qty: string, price: bigint, extra: Partial<PlaceOrderInput> = {}) =>
  market.placeOrder({
    worldId: s.worldId, orgId, productId: s.products.egg, side: 'sell', type: 'limit', quantity: D(qty), limitPrice: price,
    warehouseId: s.warehouses.farmEggs, minQuality: 0, ...extra,
  });
const buy = (orgId: string, qty: string, price: bigint | null, extra: Partial<PlaceOrderInput> = {}) =>
  market.placeOrder({
    worldId: s.worldId, orgId, productId: s.products.egg, side: 'buy', type: price === null ? 'market' : 'limit',
    quantity: D(qty), limitPrice: price, warehouseId: s.warehouses.farmEggs, minQuality: 0, ...extra,
  });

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

/** Ledger reconciles; inventory batches == Σ movements; reservations match; escrow == open escrow + unsettled trades. */
async function assertReconciled() {
  const l = await recon.reconcile(s.worldId);
  expect(l.mismatches).toEqual([]);
  expect(l.ok).toBe(true);
  const inv = await testPool().query(`
    SELECT b.id FROM inventory_batches b LEFT JOIN inventory_movements m ON m.batch_id = b.id
    GROUP BY b.id HAVING b.quantity <> COALESCE(SUM(m.delta), 0) OR b.cost_basis <> COALESCE(SUM(m.cost_delta), 0)`);
  expect(inv.rows).toEqual([]);
  const res = await testPool().query(`
    SELECT b.id FROM inventory_batches b LEFT JOIN inventory_reservations r ON r.batch_id = b.id AND r.status = 'active'
    GROUP BY b.id HAVING b.reserved <> COALESCE(SUM(r.quantity), 0)`);
  expect(res.rows).toEqual([]);
  const esc = await testPool().query(`
    SELECT
      (SELECT COALESCE(SUM(balance),0) FROM ledger_accounts WHERE world_id=$1 AND code='escrow')::text AS ledger,
      ((SELECT COALESCE(SUM(escrow_held),0) FROM market_orders WHERE world_id=$1)
       + (SELECT COALESCE(SUM(amount),0) FROM market_trades WHERE world_id=$1 AND status='awaiting_delivery'))::text AS book`,
    [s.worldId]);
  expect(esc.rows[0].ledger).toBe(esc.rows[0].book);
  // sell reservations == open sell remainder
  const sr = await testPool().query(`
    SELECT o.id FROM market_orders o
    LEFT JOIN inventory_reservations r ON r.holder_type='market_order' AND r.holder_id=o.id AND r.status='active'
    WHERE o.side='sell' AND o.world_id=$1
    GROUP BY o.id, o.quantity, o.filled, o.status
    HAVING COALESCE(SUM(r.quantity),0) <> CASE WHEN o.status IN ('open','partially_filled') THEN o.quantity - o.filled ELSE 0 END`,
    [s.worldId]);
  expect(sr.rows).toEqual([]);
}

beforeEach(async () => {
  await resetDb();
  s = await seedWorld(dbs.db, 'main');
});

afterAll(async () => {
  await dbs.onModuleDestroy();
  await closeTestPool();
});

describe('order placement & matching', () => {
  it('limit cross, partial fills, price-time priority', async () => {
    const [s1, s2, b] = [await player('S1'), await player('S2'), await player('B')];
    await stock(s1, '5');
    await stock(s2, '5');
    await fund(b, vsom(100_000));
    const o1 = await sell(s1, '3', P(800)); // earlier
    const o2 = await sell(s2, '3', P(800)); // same price, later
    const o3 = await sell(s2, '2', P(790)); // better price
    expect(o1.trades).toEqual([]);

    const r = await buy(b, '6', P(820));
    expect(r.trades.map((t) => [t.sellOrderId, D(t.quantity).toString(), t.price])).toEqual([
      [o3.order.id, '2', P(790)],
      [o1.order.id, '3', P(800)],
      [o2.order.id, '1', P(800)],
    ]);
    expect(r.order.status).toBe('filled');
    const [after2] = (await testPool().query(`SELECT status, filled FROM market_orders WHERE id=$1`, [o2.order.id])).rows;
    expect(after2.status).toBe('partially_filled');
    expect(D(after2.filled).toString()).toBe('1');
    // seller stock left the warehouse; one shipment per trade
    expect((await qtyAt(s1, s.warehouses.farmEggs)).q.toString()).toBe('2');
    const ships = (await testPool().query(`SELECT count(*)::int n FROM shipments`)).rows[0].n;
    expect(ships).toBe(3);
    await assertReconciled();
  });

  it('self-trade is prevented; only-self liquidity rests', async () => {
    const a = await player('A');
    const other = await player('O');
    await stock(a, '5');
    await stock(other, '1');
    await fund(a, vsom(50_000));
    await sell(a, '5', P(800));
    const r = await buy(a, '2', P(800));
    expect(r.trades).toEqual([]);
    expect(r.order.status).toBe('open');
    await sell(other, '1', P(810));
    const r2 = await buy(a, '1', P(850)); // skips own cheaper order, takes other's
    expect(r2.trades).toHaveLength(1);
    expect(r2.trades[0].sellerOrgId).toBe(other);
    const self = await testPool().query(`SELECT count(*)::int n FROM market_trades WHERE buyer_org_id = seller_org_id`);
    expect(self.rows[0].n).toBe(0);
    await assertReconciled();
  });

  it('buy escrow difference is refunded when trade price < limit', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '2');
    await fund(b, vsom(10_000));
    await sell(sl, '2', P(700));
    const r = await buy(b, '2', P(900));
    expect(r.trades[0].price).toBe(P(700));
    expect(r.order.escrowHeld).toBe(0n);
    // escrow holds only trade amount (until delivery); cash = 10000 − 1400 − freight
    expect(await escrow(b)).toBe(P(1400));
    expect(await cash(b)).toBe(vsom(10_000) - P(1400) - FREIGHT);
    await assertReconciled();
  });

  it('cancel releases reservation / refunds escrow', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '4');
    await fund(b, vsom(10_000));
    const so = await sell(sl, '4', P(800));
    expect((await qtyAt(sl, s.warehouses.farmEggs)).a.toString()).toBe('0');
    const bo = await buy(b, '3', P(700));
    expect(await escrow(b)).toBe(P(2100));

    await market.cancelOrder(s.worldId, sl, so.order.id);
    await market.cancelOrder(s.worldId, b, bo.order.id);
    expect((await qtyAt(sl, s.warehouses.farmEggs)).a.toString()).toBe('4');
    expect(await escrow(b)).toBe(0n);
    expect(await cash(b)).toBe(vsom(10_000));
    await expectAppError(market.cancelOrder(s.worldId, b, bo.order.id), 409, 'invalid_state_transition');
    await expectAppError(market.cancelOrder(s.worldId, sl, bo.order.id), 404); // not own order
    await assertReconciled();
  });

  it('partial fill then cancel refunds only the open remainder', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '1');
    await fund(b, vsom(10_000));
    await sell(sl, '1', P(800));
    const bo = await buy(b, '3', P(800));
    expect(bo.order.status).toBe('partially_filled');
    expect(bo.order.escrowHeld).toBe(P(1600));
    const c = await market.cancelOrder(s.worldId, b, bo.order.id);
    expect(c.status).toBe('cancelled');
    expect(await escrow(b)).toBe(P(800)); // trade amount awaiting delivery
    await assertReconciled();
  });

  it('insufficient stock / money → 409 with no side effects', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '1');
    await fund(b, P(1000));
    const before = (await testPool().query(`SELECT count(*)::int n FROM market_orders`)).rows[0].n;
    await expectAppError(sell(sl, '2', P(800)), 409, 'insufficient_inventory');
    await expectAppError(buy(b, '2', P(800)), 409, 'insufficient_funds'); // escrow 1600 > 1000
    // escrow fits but freight does not → whole order fails
    await sell(sl, '1', P(800));
    await expectAppError(buy(b, '1', P(800)), 409, 'insufficient_funds');
    expect((await testPool().query(`SELECT count(*)::int n FROM market_orders`)).rows[0].n).toBe(before + 1);
    expect((await testPool().query(`SELECT count(*)::int n FROM market_trades`)).rows[0].n).toBe(0);
    expect(await cash(b)).toBe(P(1000));
    expect((await qtyAt(sl, s.warehouses.farmEggs)).q.toString()).toBe('1');
    await assertReconciled();
  });

  it('price band: 422 outside ±25% of reference', async () => {
    const b = await player('B');
    await fund(b, vsom(10_000));
    await expectAppError(buy(b, '1', P(1001)), 422, 'price_out_of_band');
    await expectAppError(buy(b, '1', P(599)), 422, 'price_out_of_band');
    const ok = await buy(b, '1', P(1000));
    expect(ok.order.status).toBe('open');
  });

  it('market buy: escrow at band high, fills at resting price, remainder cancelled (IOC)', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '1');
    await fund(b, vsom(10_000));
    await sell(sl, '1', P(800));
    const r = await buy(b, '3', null);
    expect(r.trades).toHaveLength(1);
    expect(r.order.status).toBe('cancelled');
    expect(r.order.escrowHeld).toBe(0n);
    expect(await escrow(b)).toBe(P(800));
    expect(await cash(b)).toBe(vsom(10_000) - P(800) - FREIGHT);
    await assertReconciled();
  });

  it('resting buyer who cannot pay freight is skipped', async () => {
    const [poor, rich, sl] = [await player('Poor'), await player('Rich'), await player('S')];
    await fund(poor, P(900)); // escrow ok, freight not
    await fund(rich, vsom(10_000));
    await buy(poor, '1', P(900));
    await buy(rich, '1', P(850));
    await stock(sl, '1');
    const r = await sell(sl, '1', P(800));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].buyerOrgId).toBe(rich);
    expect(r.trades[0].price).toBe(P(850));
    await assertReconciled();
  });

  it('min quality: low-quality sell does not match a demanding buy', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '1', { quality: 60 });
    await fund(b, vsom(10_000));
    await sell(sl, '1', P(800)); // minQuality 0 on sell → no guarantee
    const r = await buy(b, '1', P(800), { minQuality: 80 });
    expect(r.trades).toEqual([]);
    await expectAppError(sell(sl, '1', P(800), { minQuality: 80 }), 409, 'insufficient_inventory');
  });

  it('30 concurrent buyers against 10 eggs → no oversell', async () => {
    const sl = await player('S');
    await stock(sl, '10');
    await sell(sl, '10', P(800));
    const buyers: string[] = [];
    for (let i = 0; i < 30; i++) {
      const b = await player(`B${i}`);
      await fund(b, vsom(5_000));
      buyers.push(b);
    }
    const results = await Promise.allSettled(buyers.map((b) => buy(b, '1', P(800))));
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    const filled = results.filter((r) => r.status === 'fulfilled' && r.value.trades.length > 0);
    expect(filled).toHaveLength(10);
    const t = await testPool().query(`SELECT COALESCE(SUM(quantity),0) q, count(*)::int n FROM market_trades`);
    expect(D(t.rows[0].q).toString()).toBe('10');
    const so = await testPool().query(`SELECT status, filled FROM market_orders WHERE org_id=$1`, [sl]);
    expect(so.rows[0].status).toBe('filled');
    expect((await qtyAt(sl, s.warehouses.farmEggs)).q.toString()).toBe('0');
    await assertReconciled();
  });
});

describe('logistics & settlement', () => {
  it('full flow: trade → shipment → delivery at eta → buyer stock, seller paid amount−fee, fees, escrow 0', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '3');
    await fund(b, vsom(10_000));
    await sell(sl, '3', P(800));
    const r = await buy(b, '3', P(800));
    const trade = r.trades[0];
    expect(trade.amount).toBe(P(2400));
    expect(trade.fee).toBe(P(48));
    const [ship] = (await testPool().query(`SELECT * FROM shipments WHERE trade_id=$1`, [trade.id])).rows;
    expect(ship.status).toBe('pending');
    expect(BigInt(ship.eta_tick)).toBe(ETA);
    expect(BigInt(ship.cost)).toBe(FREIGHT);
    expect(await cash(s.orgs.npcLogistics)).toBe(FREIGHT);

    // before eta: departs only
    await logistics.processTick({ worldId: s.worldId, tick: 1n });
    expect((await testPool().query(`SELECT status FROM shipments WHERE id=$1`, [ship.id])).rows[0].status).toBe('in_transit');
    expect((await qtyAt(b, s.warehouses.farmEggs)).q.toString()).toBe('0');

    await setTick(ETA);
    const out = await logistics.processTick({ worldId: s.worldId, tick: ETA });
    expect(out.delivered).toBe(1);
    expect((await qtyAt(b, s.warehouses.farmEggs)).q.toString()).toBe('3');
    expect(await cash(sl)).toBe(P(2400) - P(48));
    expect(await fees()).toBe(P(48));
    expect(await escrow(b)).toBe(0n);
    expect(await cash(b)).toBe(vsom(10_000) - P(2400) - FREIGHT);
    const [t2] = (await testPool().query(`SELECT status FROM market_trades WHERE id=$1`, [trade.id])).rows;
    expect(t2.status).toBe('settled');
    // cost basis + quality preserved
    const [bb] = (await testPool().query(`SELECT quality, cost_basis FROM inventory_batches WHERE org_id=$1`, [b])).rows;
    expect(bb.quality).toBe(100);
    expect(BigInt(bb.cost_basis)).toBe(3n * 63750n);
    const events = (await testPool().query(`SELECT event_type FROM outbox_events WHERE event_type IN
      ('MarketTradeCompleted','ShipmentCreated','ShipmentDelivered','MarketOrderCreated') ORDER BY created_at`)).rows.map((x) => x.event_type);
    expect(events).toEqual(expect.arrayContaining(['MarketOrderCreated', 'MarketTradeCompleted', 'ShipmentCreated', 'ShipmentDelivered']));

    // same tick twice → no double settlement / delivery
    const again = await logistics.processTick({ worldId: s.worldId, tick: ETA });
    expect(again.delivered).toBe(0);
    await logistics.advance(dbs.db as any, ship.id, ETA + 1n);
    expect((await qtyAt(b, s.warehouses.farmEggs)).q.toString()).toBe('3');
    expect(await cash(sl)).toBe(P(2400) - P(48));
    expect(await fees()).toBe(P(48));
    await assertReconciled();
  });

  it('perishables expired in transit are not delivered; buyer refunded pro-rata, seller paid for the rest', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '1', { expiresTick: 2n }); // FEFO picks it first
    await stock(sl, '1', { expiresTick: 1000n });
    await fund(b, vsom(10_000));
    await sell(sl, '2', P(800));
    await buy(b, '2', P(800));
    await setTick(ETA);
    await logistics.processTick({ worldId: s.worldId, tick: ETA });
    expect((await qtyAt(b, s.warehouses.farmEggs)).q.toString()).toBe('1');
    expect(await escrow(b)).toBe(0n);
    expect(await cash(b)).toBe(vsom(10_000) - P(800) - FREIGHT);
    expect(await cash(sl)).toBe(P(800) - P(16));
    expect(await fees()).toBe(P(16));
    const [ev] = (await testPool().query(`SELECT note FROM shipment_events WHERE status='delivered'`)).rows;
    expect(ev.note).toContain('spoiled 1.0000');
    await assertReconciled();
  });
});

describe('NPC market + stats', () => {
  it('grocery daily buy order funded from npc_budget; feed mill sells genesis feed; idempotent per day', async () => {
    const r0 = await npc.runDaily(s.worldId);
    expect(r0.activePlayers).toBe(0);
    expect(r0.groceryOrderId).toBeUndefined();
    expect(r0.feedOrderId).toBeDefined();

    // make 2 active players (each with a trade): player buys feed from the feed mill
    const [p1, p2] = [await player('P1'), await player('P2')];
    for (const p of [p1, p2]) {
      await fund(p, vsom(10_000));
      const r = await market.placeOrder({
        worldId: s.worldId, orgId: p, productId: s.products.layerFeed, side: 'buy', type: 'limit', quantity: D('0.36'),
        limitPrice: P(3750), warehouseId: s.warehouses.farmFeed, minQuality: 0, internal: true,
      });
      expect(r.trades).toHaveLength(1);
      expect(r.trades[0].sellerOrgId).toBe(s.orgs.npcFeedMill);
    }
    expect(await npc.activePlayers(dbs.db as any, s.worldId)).toBe(2);

    await setTick(24n); // day 1
    const r1 = await npc.runDaily(s.worldId);
    expect(r1.groceryOrderId).toBeDefined();
    const budget = vsom(cfg.npc.budgetPerActivePlayerVsom) * 2n;
    // demand = 5 eggs, supply = 0 → scarcity → price at band high
    expect(r1.groceryPrice).toBe(P(1000));
    expect(r1.groceryQty).toBe(D(budget.toString()).div(P(1000).toString()).toFixed(4));
    expect(await escrow(s.orgs.npcGrocery)).toBe(budget);

    const again = await npc.runDaily(s.worldId);
    expect(again.skipped).toBe(true);
    const open = await testPool().query(`SELECT count(*)::int n FROM market_orders WHERE org_id=$1 AND status IN ('open','partially_filled')`, [s.orgs.npcGrocery]);
    expect(open.rows[0].n).toBe(1);

    // per-seller cap: max(5% of order = 0.2, fair share = 2000 VSOM / 1000 VSOM = 2 eggs) → 2
    await stock(p1, '3');
    const sold = await sell(p1, '3', P(800));
    const toGrocery = sold.trades.filter((t) => t.buyerOrgId === s.orgs.npcGrocery);
    expect(toGrocery).toHaveLength(1);
    expect(D(toGrocery[0].quantity).toFixed(4)).toBe('2.0000');
    expect(sold.order.status).toBe('partially_filled');

    // next day: previous order cancelled, leftover swept back, fresh budget
    await setTick(48n);
    await npc.runDaily(s.worldId);
    const groceryOpen = await testPool().query(`SELECT count(*)::int n FROM market_orders WHERE org_id=$1 AND status IN ('open','partially_filled')`, [s.orgs.npcGrocery]);
    expect(groceryOpen.rows[0].n).toBe(1);
    // grocery holds exactly today's budget + yesterday's undelivered trade amount (leftovers swept back)
    expect((await cash(s.orgs.npcGrocery)) + (await escrow(s.orgs.npcGrocery))).toBe(budget + toGrocery[0].amount);
    await assertReconciled();
  });

  it('market.stats upserts daily OHLC', async () => {
    const [sl, b] = [await player('S'), await player('B')];
    await stock(sl, '3');
    await fund(b, vsom(20_000));
    await setTick(5n);
    await sell(sl, '1', P(800));
    await sell(sl, '1', P(820));
    await sell(sl, '1', P(790));
    await buy(b, '1', P(850)); // 790
    await buy(b, '1', P(850)); // 800
    await buy(b, '1', P(850)); // 820
    await upsertDailyPrices(dbs, s.worldId, 0n, 24n);
    await upsertDailyPrices(dbs, s.worldId, 0n, 24n); // idempotent
    const p = await market.prices(s.worldId, 'egg');
    expect(p.data).toEqual([
      { gameDay: '0', open: P(790).toString(), high: P(820).toString(), low: P(790).toString(), close: P(820).toString(), volume: '3.0000' },
    ]);
    const book = await market.book(s.worldId, 'egg');
    expect(book.bids).toEqual([]);
    expect(BigInt(book.reference)).toBe((P(790) + P(800) + P(820)) / 3n);
  });
});

