import { Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { Errors } from '../../common/errors';
import { products } from '../../db/schema';
import type { CatalogApi } from '../inventory/inventory.contract';

export interface ProductInfo {
  id: string;
  sku: string;
  nameKey: string;
  category: string;
  unit: string;
  storageClass: string;
  perishable: boolean;
  shelfLifeTicks: number | null;
}

/** Products are reference data (seeded, rarely change) — cached in memory per process. */
@Injectable()
export class CatalogService implements CatalogApi {
  private bySku = new Map<string, ProductInfo>();
  private byId = new Map<string, ProductInfo>();

  constructor(private readonly dbs: DbService) {}

  async productBySku(tx: Tx | null, sku: string): Promise<ProductInfo> {
    const hit = this.bySku.get(sku);
    if (hit) return hit;
    const [row] = await (tx ?? this.dbs.db).select().from(products).where(eq(products.sku, sku));
    if (!row) throw Errors.notFound(`Mahsulot (${sku})`);
    return this.put(row);
  }

  async productById(tx: Tx | null, id: string): Promise<ProductInfo> {
    const hit = this.byId.get(id);
    if (hit) return hit;
    const [row] = await (tx ?? this.dbs.db).select().from(products).where(eq(products.id, id));
    if (!row) throw Errors.notFound('Mahsulot');
    return this.put(row);
  }

  async listProducts(): Promise<ProductInfo[]> {
    const rows = await this.dbs.db.select().from(products).orderBy(asc(products.sku));
    return rows.map((r) => this.put(r));
  }

  /** Drop the cache (tests call this after resetDb, since ids change on reseed). */
  invalidate(): void {
    this.bySku.clear();
    this.byId.clear();
  }

  private put(r: typeof products.$inferSelect): ProductInfo {
    const p: ProductInfo = {
      id: r.id,
      sku: r.sku,
      nameKey: r.nameKey,
      category: r.category,
      unit: r.unit,
      storageClass: r.storageClass,
      perishable: r.perishable,
      shelfLifeTicks: r.shelfLifeTicks,
    };
    this.bySku.set(p.sku, p);
    this.byId.set(p.id, p);
    return p;
  }
}
