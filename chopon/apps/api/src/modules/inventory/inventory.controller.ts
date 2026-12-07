import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { CurrentOrg, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { DbService } from '../../common/db/db.service';
import { Errors } from '../../common/errors';
import { AuthGuard, OrgGuard } from '../identity/guards';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 50;

function optUuid(v: unknown, field: string): string | undefined {
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw Errors.validation({ field });
  return v;
}

/** Read-only inventory views for the current org (X-Org-Id). Mutations happen in other modules via InventoryApi. */
@Controller()
@UseGuards(AuthGuard, OrgGuard)
export class InventoryController {
  constructor(private readonly dbs: DbService) {}

  /** Warehouses of the org plus warehouses (e.g. a host farm) where the org owns stock. */
  @Get('warehouses')
  @RequirePermission('inventory:read')
  async warehouses(@CurrentOrg() org: OrgContext) {
    const r = await this.dbs.db.execute(sql`
      SELECT w.id, w.org_id AS "orgId", w.name, w.warehouse_type AS "warehouseType", w.storage_class AS "storageClass",
             w.capacity, w.location_id AS "locationId", l.name AS "locationName",
             (w.org_id = ${org.orgId}) AS "own"
      FROM warehouses w JOIN locations l ON l.id = w.location_id
      WHERE w.org_id = ${org.orgId}
         OR w.id IN (SELECT warehouse_id FROM inventory_batches WHERE org_id = ${org.orgId} AND quantity > 0)
      ORDER BY (w.org_id = ${org.orgId}) DESC, w.name, w.id`);
    return { items: r.rows };
  }

  @Get('inventory/batches')
  @RequirePermission('inventory:read')
  async batches(@CurrentOrg() org: OrgContext, @Query('productSku') productSku?: string, @Query('warehouseId') warehouseId?: string) {
    const wh = optUuid(warehouseId, 'warehouseId');
    if (productSku !== undefined && (typeof productSku !== 'string' || productSku.length > 64)) throw Errors.validation({ field: 'productSku' });
    const r = await this.dbs.db.execute(sql`
      SELECT b.id, b.warehouse_id AS "warehouseId", w.name AS "warehouseName", b.product_id AS "productId", p.sku AS "productSku",
             p.unit, b.quantity, b.reserved, b.available, b.quality, b.cost_basis::text AS "costBasis",
             b.produced_tick::text AS "producedTick", b.expires_tick::text AS "expiresTick"
      FROM inventory_batches b
      JOIN products p ON p.id = b.product_id
      JOIN warehouses w ON w.id = b.warehouse_id
      WHERE b.org_id = ${org.orgId} AND b.quantity > 0
        ${productSku ? sql`AND p.sku = ${productSku}` : sql``}
        ${wh ? sql`AND b.warehouse_id = ${wh}` : sql``}
      ORDER BY p.sku, b.expires_tick NULLS LAST, b.produced_tick, b.id
      LIMIT 500`);
    return { items: r.rows };
  }

  /** Movements of org-owned batches, newest first. cursor = opaque string from previous page's nextCursor. */
  @Get('inventory/movements')
  @RequirePermission('inventory:read')
  async movements(@CurrentOrg() org: OrgContext, @Query('batchId') batchId?: string, @Query('cursor') cursor?: string) {
    const bid = optUuid(batchId, 'batchId');
    let after: { t: string; id: string } | undefined;
    if (cursor) {
      try {
        after = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (typeof after?.t !== 'string' || !UUID_RE.test(after.id) || Number.isNaN(Date.parse(after.t))) throw new Error();
      } catch {
        throw Errors.validation({ field: 'cursor' });
      }
    }
    const r = await this.dbs.db.execute<Record<string, unknown> & { createdAt: string; id: string }>(sql`
      SELECT m.id, m.batch_id AS "batchId", p.sku AS "productSku", m.delta, m.cost_delta::text AS "costDelta", m.reason,
             m.source_type AS "sourceType", m.source_id AS "sourceId", m.game_tick::text AS "gameTick",
             to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
      FROM inventory_movements m
      JOIN inventory_batches b ON b.id = m.batch_id
      JOIN products p ON p.id = b.product_id
      WHERE b.org_id = ${org.orgId}
        ${bid ? sql`AND m.batch_id = ${bid}` : sql``}
        ${after ? sql`AND (m.created_at, m.id) < (${after.t}::timestamptz, ${after.id}::uuid)` : sql``}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ${PAGE + 1}`);
    const rows = r.rows.slice(0, PAGE);
    const last = rows[rows.length - 1];
    const nextCursor =
      r.rows.length > PAGE && last ? Buffer.from(JSON.stringify({ t: last.createdAt, id: last.id })).toString('base64url') : null;
    return { items: rows, nextCursor };
  }
}
