import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../../common/db/db.service';
import { AppError } from '../../common/errors';
import { seedWorld } from '../../db/seed';
import { closeTestPool, resetDb } from '../../../test/helpers/db';
import { CatalogService } from './catalog.service';

const dbs = new DbService();

describe('CatalogService', () => {
  beforeAll(async () => {
    await resetDb();
    await seedWorld(dbs.db, 'main');
  });
  afterAll(async () => {
    await dbs.onModuleDestroy();
    await closeTestPool();
  });

  it('resolves products by sku (cached) and lists them', async () => {
    const c = new CatalogService(dbs);
    const egg = await dbs.tx((tx) => c.productBySku(tx, 'egg'));
    expect(egg).toMatchObject({ sku: 'egg', unit: 'pcs', perishable: true, shelfLifeTicks: 720 });
    expect(await c.productById(null, egg.id)).toBe(egg);
    expect(await c.productBySku(null, 'egg')).toBe(egg);
    expect((await c.listProducts()).map((p) => p.sku)).toEqual(['egg', 'electricity', 'layer_feed', 'layer_hen', 'water']);
    await expect(c.productBySku(null, 'nope')).rejects.toBeInstanceOf(AppError);
  });
});
