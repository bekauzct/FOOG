import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { CurrentOrg, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { D, qstr } from '../../common/money';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { LogisticsService } from './logistics.service';

const ser = (s: any) => ({
  id: s.id, carrierOrgId: s.carrierOrgId, fromWarehouseId: s.fromWarehouseId, toWarehouseId: s.toWarehouseId,
  distanceKm: s.distanceKm, cost: s.cost.toString(), payerOrgId: s.payerOrgId, tradeId: s.tradeId, status: s.status,
  departTick: s.departTick?.toString() ?? null, etaTick: s.etaTick?.toString() ?? null,
  deliveredTick: s.deliveredTick?.toString() ?? null, createdAt: s.createdAt,
});

@Controller('logistics')
@UseGuards(AuthGuard, OrgGuard)
export class LogisticsController {
  constructor(private readonly logistics: LogisticsService) {}

  @Get('shipments')
  @RequirePermission('logistics:read')
  async list(@CurrentOrg() org: OrgContext, @Query('limit') limit?: string) {
    const rows = await this.logistics.listForOrg(org.orgId, org.worldId, limit ? Number(limit) || 50 : 50);
    return { data: rows.map(ser) };
  }

  @Get('shipments/:id')
  @RequirePermission('logistics:read')
  async get(@CurrentOrg() org: OrgContext, @Param('id', new ParseUUIDPipe()) id: string) {
    const s = await this.logistics.getForOrg(org.orgId, org.worldId, id);
    return {
      ...ser(s),
      items: s.items.map((i) => ({
        productId: i.productId, quantity: qstr(D(i.quantity)), costBasis: i.costBasis.toString(), quality: i.quality,
        expiresTick: i.expiresTick?.toString() ?? null, ownerOrgId: i.ownerOrgId,
      })),
      events: s.events.map((e) => ({ status: e.status, gameTick: e.gameTick.toString(), note: e.note, createdAt: e.createdAt })),
    };
  }
}
