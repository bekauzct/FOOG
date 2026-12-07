import { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '../../common/http/bigint-json';
import { DbModule, DbService } from '../../common/db/db.service';
import { D } from '../../common/money';
import { organizations } from '../../db/schema';
import { seedWorld, SeedResult } from '../../db/seed';
import { closeTestPool, resetDb } from '../../../test/helpers/db';
import { CatalogModule } from '../catalog/catalog.module';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { InventoryModule } from './inventory.module';
import { InventoryService } from './inventory.service';

/** Fake guards: X-Org-Id is trusted as-is (membership is the identity module's concern). */
class FakeAuth implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    ctx.switchToHttp().getRequest().user = { id: '00000000-0000-0000-0000-000000000001', name: 't', roles: ['user'] };
    return true;
  }
}
class FakeOrg implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    req.org = { orgId: req.headers['x-org-id'], worldId: 'w', memberRole: 'owner' };
    return true;
  }
}

describe('Inventory / catalog read endpoints', () => {
  let app: INestApplication;
  let s: SeedResult;
  let player: string;
  let batchId: string;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [DbModule, InventoryModule, CatalogModule] })
      .overrideGuard(AuthGuard).useClass(FakeAuth)
      .overrideGuard(OrgGuard).useClass(FakeOrg)
      .compile();
    app = mod.createNestApplication();
    await app.init();
    const dbs = app.get(DbService);
    await resetDb();
    s = await seedWorld(dbs.db, 'main');
    [{ id: player }] = await dbs.db.insert(organizations).values({ worldId: s.worldId, name: 'P', kind: 'player' }).returning();
    const inv = app.get(InventoryService);
    ({ batchId } = await dbs.tx((tx) =>
      inv.receive(tx, { orgId: player, warehouseId: s.warehouses.farmFeed, productId: s.products.layerFeed, quantity: D('0.36'), costBasis: 135000n, producedTick: 0n, reason: 'purchase' }),
    ));
    for (let i = 0; i < 3; i++) {
      await dbs.tx((tx) =>
        inv.consume(tx, { orgId: player, warehouseId: s.warehouses.farmFeed, productId: s.products.layerFeed, quantity: D('0.01'), reason: 'feed' }),
      );
    }
  });
  afterAll(async () => {
    await app.close();
    await closeTestPool();
  });

  it('GET /warehouses includes the host farm warehouse where the player owns stock', async () => {
    const r = await request(app.getHttpServer()).get('/warehouses').set('X-Org-Id', player).expect(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0]).toMatchObject({ id: s.warehouses.farmFeed, orgId: s.orgs.npcFarm, own: false, storageClass: 'dry' });
    const farm = await request(app.getHttpServer()).get('/warehouses').set('X-Org-Id', s.orgs.npcFarm).expect(200);
    expect(farm.body.items.map((w: { id: string }) => w.id).sort()).toEqual([s.warehouses.farmEggs, s.warehouses.farmFeed].sort());
  });

  it('GET /inventory/batches returns only org-owned batches with available', async () => {
    const r = await request(app.getHttpServer()).get('/inventory/batches?productSku=layer_feed').set('X-Org-Id', player).expect(200);
    expect(r.body.items).toEqual([expect.objectContaining({ id: batchId, productSku: 'layer_feed', quantity: '0.3300', available: '0.3300', costBasis: '123750' })]);
    const farm = await request(app.getHttpServer()).get('/inventory/batches').set('X-Org-Id', s.orgs.npcFarm).expect(200);
    expect(farm.body.items).toEqual([]);
    await request(app.getHttpServer()).get('/inventory/batches?warehouseId=bad').set('X-Org-Id', player).expect(400);
  });

  it('GET /inventory/movements paginates newest first and hides other orgs', async () => {
    const all = await request(app.getHttpServer()).get(`/inventory/movements?batchId=${batchId}`).set('X-Org-Id', player).expect(200);
    expect(all.body.items).toHaveLength(4);
    expect(all.body.nextCursor).toBeNull();
    expect(all.body.items.map((m: { reason: string }) => m.reason).sort()).toEqual(['feed', 'feed', 'feed', 'purchase']);
    const other = await request(app.getHttpServer()).get(`/inventory/movements?batchId=${batchId}`).set('X-Org-Id', s.orgs.npcFarm).expect(200);
    expect(other.body.items).toEqual([]);
    await request(app.getHttpServer()).get('/inventory/movements?cursor=zzz').set('X-Org-Id', player).expect(400);
  });

  it('GET /catalog/products', async () => {
    const r = await request(app.getHttpServer()).get('/catalog/products').expect(200);
    expect(r.body.items).toHaveLength(5);
  });
});
