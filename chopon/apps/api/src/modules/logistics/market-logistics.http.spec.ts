/** HTTP tests: real MarketModule + LogisticsModule + guards + idempotency interceptor. */
import '../../common/http/bigint-json';
import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestUser, TestUser } from '../../../test/helpers/auth';
import { closeTestPool, resetDb, testPool } from '../../../test/helpers/db';
import { DbModule, DbService } from '../../common/db/db.service';
import { AllExceptionsFilter } from '../../common/http/all-exceptions.filter';
import { D, vsom } from '../../common/money';
import { seedWorld, SeedResult } from '../../db/seed';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { INVENTORY_API, InventoryApi } from '../inventory/inventory.contract';
import { IdempotencyInterceptor } from '../ledger/idempotency.interceptor';
import { LEDGER_API, LedgerApi } from '../ledger/ledger.contract';
import { LedgerModule } from '../ledger/ledger.module';
import { MarketModule } from '../market/market.module';
import { LogisticsModule } from './logistics.module';

let app: INestApplication;
let dbs: DbService;
let s: SeedResult;
let seller: TestUser;
let buyer: TestUser;
let outsider: TestUser;
let keySeq = 0;

const http = () => request(app.getHttpServer());
const post = (u: TestUser, path: string, body: unknown) =>
  http().post(`/api/v1${path}`).set('Authorization', `Bearer ${u.accessToken}`).set('X-Org-Id', u.orgId)
    .set('Idempotency-Key', `k-${++keySeq}`).send(body as object);
const get = (u: TestUser, path: string) =>
  http().get(`/api/v1${path}`).set('Authorization', `Bearer ${u.accessToken}`).set('X-Org-Id', u.orgId);

beforeAll(async () => {
  await resetDb();
  const mod = await Test.createTestingModule({
    imports: [DbModule, LedgerModule, MarketModule, LogisticsModule],
    providers: [{ provide: APP_INTERCEPTOR, useExisting: IdempotencyInterceptor }],
  }).compile();
  app = mod.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  dbs = app.get(DbService);
  s = await seedWorld(dbs.db, 'main');
  seller = await createTestUser(dbs, { name: 'Sotuvchi' });
  buyer = await createTestUser(dbs, { name: 'Xaridor' });
  outsider = await createTestUser(dbs, { name: 'Begona' });
  const ledger = app.get<LedgerApi>(LEDGER_API);
  const inv = app.get<InventoryApi>(INVENTORY_API);
  await dbs.tx(async (tx) => {
    await ledger.post(tx, {
      worldId: s.worldId, txType: 'test_mint', idempotencyKey: 'http:mint:buyer',
      postings: [{ account: { system: 'mint' }, amount: -vsom(20_000) }, { account: { orgId: buyer.orgId, code: 'cash' }, amount: vsom(20_000) }],
    });
    await inv.receive(tx, {
      orgId: seller.orgId, warehouseId: s.warehouses.farmEggs, productId: s.products.egg, quantity: D(5), costBasis: 5n * 63750n,
      producedTick: 0n, reason: 'purchase',
    });
  });
});

afterAll(async () => {
  await app?.close();
  await closeTestPool();
});

describe('market + logistics HTTP', () => {
  it('stages are registered with the clock registry', () => {
    const names = app.get(TickStageRegistry).list().map((x) => `${x.order}:${x.name}`);
    expect(names).toEqual(expect.arrayContaining(['80:logistics', '120:market.npc', '120:market.stats']));
  });

  it('400 forbidden_field for client-sent price/cost fields; 400 validation; 428 without key', async () => {
    const base = { productSku: 'egg', side: 'buy', type: 'limit', quantity: '1', limitPrice: '80000', warehouseId: s.warehouses.farmEggs };
    const r1 = await post(buyer, '/market/orders', { ...base, price: '1' });
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('forbidden_field');
    const r2 = await post(buyer, '/market/orders', { ...base, escrowHeld: '0' });
    expect(r2.body.error.code).toBe('forbidden_field');
    const r3 = await post(buyer, '/market/orders', { ...base, quantity: 1 });
    expect(r3.status).toBe(400);
    expect(r3.body.error.code).toBe('validation_failed');
    const r4 = await post(buyer, '/market/orders', { ...base, limitPrice: undefined });
    expect(r4.body.error.code).toBe('validation_failed');
    const r5 = await http().post('/api/v1/market/orders').set('Authorization', `Bearer ${buyer.accessToken}`)
      .set('X-Org-Id', buyer.orgId).send(base);
    expect(r5.status).toBe(428);
  });

  it('422 price_out_of_band', async () => {
    const r = await post(buyer, '/market/orders', {
      productSku: 'egg', side: 'buy', type: 'limit', quantity: '1', limitPrice: '200000', warehouseId: s.warehouses.farmEggs,
    });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('price_out_of_band');
  });

  it('403 when buying into a foreign non-custody warehouse', async () => {
    const r = await post(buyer, '/market/orders', {
      productSku: 'egg', side: 'buy', type: 'limit', quantity: '1', limitPrice: '80000', warehouseId: s.warehouses.grocery,
    });
    expect(r.status).toBe(403);
  });

  it('sell → book → buy (idempotent replay) → orders → shipment → delivery via stage', async () => {
    const so = await post(seller, '/market/orders', {
      productSku: 'egg', side: 'sell', type: 'limit', quantity: '3', limitPrice: '80000', warehouseId: s.warehouses.farmEggs,
    });
    expect(so.status).toBe(201);
    expect(so.body.order.status).toBe('open');

    const book = await get(buyer, '/market/products/egg/book');
    expect(book.status).toBe(200);
    expect(book.body.asks).toEqual([{ price: '80000', quantity: '3.0000', orders: 1 }]);
    expect(book.body.reference).toBe('80000');

    const body = { productSku: 'egg', side: 'buy', type: 'limit', quantity: '2', limitPrice: '85000', warehouseId: s.warehouses.farmEggs };
    const key = 'buy-once';
    const send = () => http().post('/api/v1/market/orders').set('Authorization', `Bearer ${buyer.accessToken}`)
      .set('X-Org-Id', buyer.orgId).set('Idempotency-Key', key).send(body);
    const b1 = await send();
    expect(b1.status).toBe(201);
    expect(b1.body.trades).toHaveLength(1);
    expect(b1.body.trades[0]).toMatchObject({ price: '80000', amount: '160000', fee: '3200', status: 'awaiting_delivery' });
    const b2 = await send();
    expect(b2.status).toBe(201);
    expect(b2.body.order.id).toBe(b1.body.order.id);
    expect((await testPool().query(`SELECT count(*)::int n FROM market_trades`)).rows[0].n).toBe(1);

    const orders = await get(buyer, '/orders');
    expect(orders.status).toBe(200);
    expect(orders.body.orders).toHaveLength(1);
    expect(orders.body.trades).toHaveLength(1);

    const shipmentId = b1.body.trades[0].shipmentId;
    const list = await get(seller, '/logistics/shipments');
    expect(list.body.data.map((x: any) => x.id)).toEqual([shipmentId]);
    const one = await get(buyer, `/logistics/shipments/${shipmentId}`);
    expect(one.status).toBe(200);
    expect(one.body.items[0]).toMatchObject({ quantity: '2.0000', ownerOrgId: buyer.orgId });
    expect((await get(outsider, `/logistics/shipments/${shipmentId}`)).status).toBe(404);

    const stage = app.get(TickStageRegistry).list().find((x) => x.name === 'logistics')!;
    await stage.run(dbs, { worldId: s.worldId, tick: 3n, ticksPerGameDay: 24, gameDay: 0n, isDayEnd: false, seed: () => 0 });
    const delivered = await get(buyer, `/logistics/shipments/${shipmentId}`);
    expect(delivered.body.status).toBe('delivered');
    expect(delivered.body.events.map((e: any) => e.status)).toEqual(['pending', 'in_transit', 'delivered']);
    const t = await get(seller, '/orders');
    expect(t.body.trades[0].status).toBe('settled');
  });

  it('DELETE /market/orders/:id cancels and releases', async () => {
    const [o] = (await testPool().query(`SELECT id FROM market_orders WHERE org_id=$1 AND status='partially_filled'`, [seller.orgId])).rows;
    const other = await http().delete(`/api/v1/market/orders/${o.id}`).set('Authorization', `Bearer ${buyer.accessToken}`).set('X-Org-Id', buyer.orgId);
    expect(other.status).toBe(404);
    const r = await http().delete(`/api/v1/market/orders/${o.id}`).set('Authorization', `Bearer ${seller.accessToken}`).set('X-Org-Id', seller.orgId);
    expect(r.status).toBe(200);
    expect(r.body.order.status).toBe('cancelled');
    const inv = await testPool().query(
      `SELECT SUM(available) a FROM inventory_batches WHERE org_id=$1 AND product_id=$2`, [seller.orgId, s.products.egg]);
    expect(D(inv.rows[0].a).toString()).toBe('3');
    const prices = await get(seller, '/market/products/egg/prices');
    expect(prices.status).toBe(200);
    expect(prices.body.interval).toBe('day');
  });
});
